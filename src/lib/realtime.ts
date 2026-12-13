// =============================================================================
// Real-time grievance stream (Server-Sent Events) client hook.
//
// Opens an EventSource to /api/events/stream and surfaces grievance:created /
// :assigned / :updated events plus a live-connection flag. The server scopes
// every event by role + Dhaka jurisdiction, so a portal only receives what it
// is allowed to see.
// =============================================================================
import { useEffect, useRef, useState } from 'react';
import { getInMemoryAuthToken } from './api';
import type { CityCorporation } from '../shared/types';

export type GrievanceStreamEventName = 'grievance:created' | 'grievance:assigned' | 'grievance:updated';

export interface GrievanceStreamEvent {
  event: GrievanceStreamEventName;
  complaintId: string;
  trackingCode: string;
  titleSummary: string;
  cityCorporation: CityCorporation | null;
  zone: string | null;
  ward: string | null;
  locationLabel: string;
  urgencyTier: string;
  status: string;
  at: string;
}

const EVENT_NAMES: GrievanceStreamEventName[] = [
  'grievance:created',
  'grievance:assigned',
  'grievance:updated',
];

/**
 * Subscribe to the live grievance stream while `enabled` is true.
 * Returns `{ connected }` for a "● Live" indicator. EventSource auto-reconnects.
 */
export function useGrievanceStream(
  enabled: boolean,
  onEvent: (e: GrievanceStreamEvent) => void,
): { connected: boolean } {
  const [connected, setConnected] = useState(false);
  const handlerRef = useRef(onEvent);
  handlerRef.current = onEvent;

  useEffect(() => {
    if (!enabled || typeof EventSource === 'undefined') {
      setConnected(false);
      return;
    }
    const token = getInMemoryAuthToken();
    const url = token
      ? `/api/events/stream?token=${encodeURIComponent(token)}`
      : '/api/events/stream';
    const es = new EventSource(url, { withCredentials: true });

    const markUp = () => setConnected(true);
    es.addEventListener('connected', markUp);
    es.onopen = markUp;
    es.onerror = () => setConnected(false);

    const listeners = EVENT_NAMES.map((name) => {
      const listener = (ev: MessageEvent) => {
        try {
          handlerRef.current(JSON.parse(ev.data) as GrievanceStreamEvent);
          setConnected(true);
        } catch {
          /* ignore malformed frame */
        }
      };
      es.addEventListener(name, listener as EventListener);
      return { name, listener };
    });

    return () => {
      es.removeEventListener('connected', markUp);
      listeners.forEach(({ name, listener }) =>
        es.removeEventListener(name, listener as EventListener),
      );
      es.close();
      setConnected(false);
    };
  }, [enabled]);

  return { connected };
}
