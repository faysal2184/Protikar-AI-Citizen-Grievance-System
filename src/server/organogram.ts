import type { CitizenIdentity, DoptorSeat, GisJurisdiction } from '../shared/types.ts';

export const CITIZEN_PROFILES: CitizenIdentity[] = [
  {
    uctToken: 'UCT-BD-2026-984102',
    citizenUctHash: '8a4f2c9e1d0b7a3f5c8e2d1a9b4c7f0e3a2b5d8c1f4e7a0b3c6d9e2f5a8b1c4d',
    displayName: 'Tariqul Islam (Verified NID)',
    nidMasked: 'NID ****-****-4821',
    phoneMasked: '+880 17**-***814',
    credibilityScore: 96,
    falseStrikeCount: 0,
    requiresPreModeration: false,
  },
  {
    uctToken: 'UCT-BD-2026-331940',
    citizenUctHash: '4d9e2a1c7b8f0e3d5a6c9b2e1f4a7d0c3b6e9a2d5f8c1b4e7a0d3c6f9b2e5a8c',
    displayName: 'Nusrat Jahan Mim (Verified ekID)',
    nidMasked: 'NID ****-****-1193',
    phoneMasked: '+880 18**-***302',
    credibilityScore: 100,
    falseStrikeCount: 0,
    requiresPreModeration: false,
  },
  {
    uctToken: 'UCT-BD-2026-550129',
    citizenUctHash: 'c2f7b1a9e4d03c8f6a2b5e9d1c4f7a0b3e6d9c2f5a8b1e4d7c0a3f6b9e2d5c8a',
    displayName: 'Rafiq Mia (UDC Assisted Entry)',
    nidMasked: 'NID ****-****-7740',
    phoneMasked: '+880 19**-***921',
    credibilityScore: 68,
    falseStrikeCount: 1,
    requiresPreModeration: false,
  },
];

export const DOPTOR_SEATS: Record<string, DoptorSeat> = {
  // Dhaka WASA
  FIELD_WASA_MIRPUR: {
    doptorSeatId: 'FIELD_WASA_MIRPUR',
    doptorOfficeId: 'WASA_MODS_ZONE_4',
    ministryCode: 'MIN_LGRD',
    directorateCode: 'DHAKA_WASA',
    designationTitleEn: 'Sub-Assistant Engineer (MODS Zone-4, Mirpur)',
    designationTitleBn: 'উপ-সহকারী প্রকৌশলী (মডস জোন-৪, মিরপুর)',
    roleLevel: 'FIELD_WORKER',
    adminGeoCode: '302614',
    incumbentOfficerId: 'OFF-WASA-409',
    incumbentOfficerName: 'Md. Kamrul Hasan',
    isVacant: false,
    additionalChargeSeatId: null,
    immediateSupervisorSeatId: 'EXEC_ENG_WASA_MODS4',
    esbIntegrationTier: 1,
  },
  EXEC_ENG_WASA_MODS4: {
    doptorSeatId: 'EXEC_ENG_WASA_MODS4',
    doptorOfficeId: 'WASA_MODS_ZONE_4',
    ministryCode: 'MIN_LGRD',
    directorateCode: 'DHAKA_WASA',
    designationTitleEn: 'Executive Engineer (Dhaka WASA MODS-4)',
    designationTitleBn: 'নির্বাহী প্রকৌশলী (ঢাকা ওয়াসা মডস-৪)',
    roleLevel: 'DISTRICT_DC_OR_EXEC_ENG',
    adminGeoCode: '302614',
    incumbentOfficerId: 'OFF-WASA-102',
    incumbentOfficerName: 'Engr. Farhana Yasmin',
    isVacant: false,
    additionalChargeSeatId: null,
    immediateSupervisorSeatId: 'GRO_DHAKA_WASA_HQ',
    esbIntegrationTier: 1,
  },
  GRO_DHAKA_WASA_HQ: {
    doptorSeatId: 'GRO_DHAKA_WASA_HQ',
    doptorOfficeId: 'DHAKA_WASA_HQ',
    ministryCode: 'MIN_LGRD',
    directorateCode: 'DHAKA_WASA',
    designationTitleEn: 'Grievance Redress Officer (অনিক - ঢাকা ওয়াসা)',
    designationTitleBn: 'অভিযোগ প্রতিকার কর্মকর্তা (অনিক - ঢাকা ওয়াসা)',
    roleLevel: 'GRO',
    adminGeoCode: '3026',
    incumbentOfficerId: 'OFF-WASA-011',
    incumbentOfficerName: 'A.K.M. Mahbubur Rahman',
    isVacant: false,
    additionalChargeSeatId: null,
    immediateSupervisorSeatId: 'CABINET_GRS_CELL',
    esbIntegrationTier: 1,
  },

  // DESCO / DPDC Power
  EXEC_ENG_DPDC_MIRPUR: {
    doptorSeatId: 'EXEC_ENG_DPDC_MIRPUR',
    doptorOfficeId: 'DPDC_NOCS_MIRPUR',
    ministryCode: 'MIN_POWER',
    directorateCode: 'DPDC',
    designationTitleEn: 'Executive Engineer (DPDC / DESCO Distribution, Mirpur)',
    designationTitleBn: 'নির্বাহী প্রকৌশলী (বিদ্যুৎ বিতরণ, মিরপুর)',
    roleLevel: 'DISTRICT_DC_OR_EXEC_ENG',
    adminGeoCode: '302614',
    incumbentOfficerId: 'OFF-PWR-218',
    incumbentOfficerName: 'Engr. Tanvir Ahmed',
    isVacant: false,
    additionalChargeSeatId: null,
    immediateSupervisorSeatId: 'GRO_POWER_DIV',
    esbIntegrationTier: 1,
  },
  FIELD_DESCO_UTTARA: {
    doptorSeatId: 'FIELD_DESCO_UTTARA',
    doptorOfficeId: 'DESCO_S_D_UTTARA',
    ministryCode: 'MIN_POWER',
    directorateCode: 'DESCO',
    designationTitleEn: 'Line Maintenance Supervisor (DESCO Uttara)',
    designationTitleBn: 'লাইন রক্ষণাবেক্ষণ তত্ত্বাবধায়ক (ডেসকো উত্তরা)',
    roleLevel: 'UNIT_SUPERVISOR',
    adminGeoCode: '302695',
    incumbentOfficerId: null, // Intentionally VACANT to demonstrate Zero-Black-Hole fallback!
    incumbentOfficerName: null,
    isVacant: true,
    additionalChargeSeatId: 'EXEC_ENG_DPDC_MIRPUR',
    immediateSupervisorSeatId: 'GRO_POWER_DIV',
    esbIntegrationTier: 1,
  },
  GRO_POWER_DIV: {
    doptorSeatId: 'GRO_POWER_DIV',
    doptorOfficeId: 'POWER_DIVISION_HQ',
    ministryCode: 'MIN_POWER',
    directorateCode: 'POWER_DIV',
    designationTitleEn: 'Grievance Redress Officer (অনিক - বিদ্যুৎ বিভাগ)',
    designationTitleBn: 'অভিযোগ প্রতিকার কর্মকর্তা (অনিক - বিদ্যুৎ বিভাগ)',
    roleLevel: 'GRO',
    adminGeoCode: '3026',
    incumbentOfficerId: 'OFF-PWR-007',
    incumbentOfficerName: 'Sadia Afrin',
    isVacant: false,
    additionalChargeSeatId: null,
    immediateSupervisorSeatId: 'CABINET_GRS_CELL',
    esbIntegrationTier: 1,
  },

  // DNCC / DSCC City Corporations
  ZEO_DNCC_ZONE_2: {
    doptorSeatId: 'ZEO_DNCC_ZONE_2',
    doptorOfficeId: 'DNCC_ZONE_02_MIRPUR',
    ministryCode: 'MIN_LGRD',
    directorateCode: 'DNCC',
    designationTitleEn: 'Zonal Executive Officer (DNCC Zone-2, Mirpur)',
    designationTitleBn: 'আঞ্চলিক নির্বাহী কর্মকর্তা (ডিএনসিসি অঞ্চল-২)',
    roleLevel: 'UNIT_SUPERVISOR',
    adminGeoCode: '302614',
    incumbentOfficerId: 'OFF-DNCC-082',
    incumbentOfficerName: 'Md. Ziaur Rahman',
    isVacant: false,
    additionalChargeSeatId: null,
    immediateSupervisorSeatId: 'GRO_DNCC_HQ',
    esbIntegrationTier: 1,
  },
  EXEC_ENG_DSCC_DHANMONDI: {
    doptorSeatId: 'EXEC_ENG_DSCC_DHANMONDI',
    doptorOfficeId: 'DSCC_ZONE_01',
    ministryCode: 'MIN_LGRD',
    directorateCode: 'DSCC',
    designationTitleEn: 'Executive Engineer (Civil Roads, DSCC Zone-1)',
    designationTitleBn: 'নির্বাহী প্রকৌশলী (সড়ক, ডিএসসিসি অঞ্চল-১)',
    roleLevel: 'DISTRICT_DC_OR_EXEC_ENG',
    adminGeoCode: '302616',
    incumbentOfficerId: 'OFF-DSCC-301',
    incumbentOfficerName: 'Engr. Nafisa Chowdhury',
    isVacant: false,
    additionalChargeSeatId: null,
    immediateSupervisorSeatId: 'GRO_DNCC_HQ',
    esbIntegrationTier: 1,
  },
  GRO_DNCC_HQ: {
    doptorSeatId: 'GRO_DNCC_HQ',
    doptorOfficeId: 'DNCC_NAGAR_BHABAN',
    ministryCode: 'MIN_LGRD',
    directorateCode: 'DNCC',
    designationTitleEn: 'Chief GRO (অনিক - সিটি কর্পোরেশন)',
    designationTitleBn: 'প্রধান অভিযোগ প্রতিকার কর্মকর্তা (সিটি কর্পোরেশন)',
    roleLevel: 'GRO',
    adminGeoCode: '3026',
    incumbentOfficerId: 'OFF-DNCC-004',
    incumbentOfficerName: 'Brig. Gen. (Retd.) Shafiqul Islam',
    isVacant: false,
    additionalChargeSeatId: null,
    immediateSupervisorSeatId: 'DC_DHAKA',
    esbIntegrationTier: 1,
  },

  // Savar Upazila / RHD / LGED / District & Divisional Arbitration
  UNO_SAVAR: {
    doptorSeatId: 'UNO_SAVAR',
    doptorOfficeId: 'OFFICE_UNO_SAVAR',
    ministryCode: 'MIN_PUB_ADMIN',
    directorateCode: 'FIELD_ADMIN',
    designationTitleEn: 'Upazila Nirbahi Officer (UNO, Savar)',
    designationTitleBn: 'উপজেলা নির্বাহী অফিসার (ইউএনও, সাভার)',
    roleLevel: 'GRO',
    adminGeoCode: '302672',
    incumbentOfficerId: 'OFF-BCS-1842',
    incumbentOfficerName: 'Abu Bakar Siddique',
    isVacant: false,
    additionalChargeSeatId: null,
    immediateSupervisorSeatId: 'DC_DHAKA',
    esbIntegrationTier: 2,
  },
  EXEC_ENG_LGED_SAVAR: {
    doptorSeatId: 'EXEC_ENG_LGED_SAVAR',
    doptorOfficeId: 'LGED_SAVAR_UPAZILA',
    ministryCode: 'MIN_LGRD',
    directorateCode: 'LGED',
    designationTitleEn: 'Upazila Engineer (LGED, Savar)',
    designationTitleBn: 'উপজেলা প্রকৌশলী (এলজিইডি, সাভার)',
    roleLevel: 'UNIT_SUPERVISOR',
    adminGeoCode: '302672',
    incumbentOfficerId: 'OFF-LGED-551',
    incumbentOfficerName: 'Engr. Ashraful Alam',
    isVacant: false,
    additionalChargeSeatId: null,
    immediateSupervisorSeatId: 'UNO_SAVAR',
    esbIntegrationTier: 3, // Zero-IT Lite Portal
  },
  DC_DHAKA: {
    doptorSeatId: 'DC_DHAKA',
    doptorOfficeId: 'DC_OFFICE_DHAKA',
    ministryCode: 'MIN_PUB_ADMIN',
    directorateCode: 'FIELD_ADMIN',
    designationTitleEn: 'Deputy Commissioner & District Arbitrator (Dhaka)',
    designationTitleBn: 'জেলা প্রশাসক ও সালিশকারী কর্মকর্তা (ঢাকা)',
    roleLevel: 'DISTRICT_DC_OR_EXEC_ENG',
    adminGeoCode: '3026',
    incumbentOfficerId: 'OFF-BCS-912',
    incumbentOfficerName: 'Tanvir Ahmed, NDC',
    isVacant: false,
    additionalChargeSeatId: null,
    immediateSupervisorSeatId: 'DIV_COMM_DHAKA',
    esbIntegrationTier: 1,
  },
  DIV_COMM_DHAKA: {
    doptorSeatId: 'DIV_COMM_DHAKA',
    doptorOfficeId: 'DIV_COMM_OFFICE_DHAKA',
    ministryCode: 'MIN_PUB_ADMIN',
    directorateCode: 'FIELD_ADMIN',
    designationTitleEn: 'Divisional Commissioner (Dhaka Division)',
    designationTitleBn: 'বিভাগীয় কমিশনার (ঢাকা বিভাগ)',
    roleLevel: 'DIVISIONAL_COMM_OR_DG',
    adminGeoCode: '30',
    incumbentOfficerId: 'OFF-BCS-401',
    incumbentOfficerName: 'Sharaf Uddin Ahmed',
    isVacant: false,
    additionalChargeSeatId: null,
    immediateSupervisorSeatId: 'CABINET_GRS_CELL',
    esbIntegrationTier: 1,
  },
  CABINET_GRS_CELL: {
    doptorSeatId: 'CABINET_GRS_CELL',
    doptorOfficeId: 'CABINET_DIVISION_GRS',
    ministryCode: 'CABINET_DIV',
    directorateCode: 'GRS_CENTRAL_CELL',
    designationTitleEn: 'Secretary & Central GRS Oversight Cell (Cabinet Division)',
    designationTitleBn: 'সচিব ও কেন্দ্রীয় জিআরএস সেল (মন্ত্রিপরিষদ বিভাগ)',
    roleLevel: 'MINISTRY_SECRETARY_CABINET',
    adminGeoCode: '00',
    incumbentOfficerId: 'OFF-CAB-001',
    incumbentOfficerName: 'Dr. Mahmudul Haque',
    isVacant: false,
    additionalChargeSeatId: null,
    immediateSupervisorSeatId: null,
    esbIntegrationTier: 1,
  },
  TRIAGE_OFF_GRS: {
    doptorSeatId: 'TRIAGE_OFF_GRS',
    doptorOfficeId: 'GRS_NATIONAL_TRIAGE',
    ministryCode: 'CABINET_DIV',
    directorateCode: 'GRS_TRIAGE',
    designationTitleEn: 'Triage Officer (National AI Routing Desk)',
    designationTitleBn: 'ট্রায়াজ কর্মকর্তা (জাতীয় এআই রাউটিং ডেস্ক)',
    roleLevel: 'GRO',
    adminGeoCode: '00',
    incumbentOfficerId: 'OFF-TRI-104',
    incumbentOfficerName: 'Tariqul Islam',
    isVacant: false,
    additionalChargeSeatId: null,
    immediateSupervisorSeatId: 'HIGH_AUTH_CABINET',
    esbIntegrationTier: 1,
  },
  DEPT_HEAD_LGD: {
    doptorSeatId: 'DEPT_HEAD_LGD',
    doptorOfficeId: 'LGD_DIRECTORATE_HQ',
    ministryCode: 'MIN_LGRD',
    directorateCode: 'LGD',
    designationTitleEn: 'Department Head (Local Government Division)',
    designationTitleBn: 'বিভাগীয় প্রধান (স্থানীয় সরকার বিভাগ)',
    roleLevel: 'DIVISIONAL_COMM_OR_DG',
    adminGeoCode: '30',
    incumbentOfficerId: 'OFF-LGD-002',
    incumbentOfficerName: 'Engr. Mahmudul Haque',
    isVacant: false,
    additionalChargeSeatId: null,
    immediateSupervisorSeatId: 'HIGH_AUTH_CABINET',
    esbIntegrationTier: 1,
  },
  HIGH_AUTH_CABINET: {
    doptorSeatId: 'HIGH_AUTH_CABINET',
    doptorOfficeId: 'CABINET_OVERSIGHT_DIV',
    ministryCode: 'CABINET_DIV',
    directorateCode: 'CABINET_OVERSIGHT',
    designationTitleEn: 'High Authority / Cabinet Oversight Secretary',
    designationTitleBn: 'উচ্চ কর্তৃপক্ষ / মন্ত্রিপরিষদ তদারকি সচিব',
    roleLevel: 'MINISTRY_SECRETARY_CABINET',
    adminGeoCode: '00',
    incumbentOfficerId: 'OFF-CAB-009',
    incumbentOfficerName: 'Dr. Shahriar Kabir',
    isVacant: false,
    additionalChargeSeatId: null,
    immediateSupervisorSeatId: null,
    esbIntegrationTier: 1,
  },
  SYS_ADMIN_CENTRAL: {
    doptorSeatId: 'SYS_ADMIN_CENTRAL',
    doptorOfficeId: 'A2I_GRS_INFRA_OPS',
    ministryCode: 'ICT_DIV',
    directorateCode: 'GRS_SYS_ADMIN',
    designationTitleEn: 'System Administrator (National ESB & Audit Ledger)',
    designationTitleBn: 'সিস্টেম অ্যাডমিনিস্ট্রেটর (জাতীয় ইএসবি ও অডিট লেজার)',
    roleLevel: 'MINISTRY_SECRETARY_CABINET',
    adminGeoCode: '00',
    incumbentOfficerId: 'OFF-ADM-001',
    incumbentOfficerName: 'Faysal Mahmud (Admin)',
    isVacant: false,
    additionalChargeSeatId: null,
    immediateSupervisorSeatId: null,
    esbIntegrationTier: 1,
  },

  // 999 / Fire Service / MoDMR Disaster Stream
  CMD_999_DISASTER_STREAM: {
    doptorSeatId: 'CMD_999_DISASTER_STREAM',
    doptorOfficeId: 'NATIONAL_999_MODMR',
    ministryCode: 'MIN_MODMR',
    directorateCode: 'FSCD_999_CPP',
    designationTitleEn: 'Emergency Command Desk (999 / Fire Service / CPP)',
    designationTitleBn: 'জরুরি কমান্ড ডেস্ক (৯৯৯ / ফায়ার সার্ভিস / সিপিপি)',
    roleLevel: 'UNIT_SUPERVISOR',
    adminGeoCode: '00',
    incumbentOfficerId: 'OFF-999-101',
    incumbentOfficerName: 'Lt. Col. Rezwan Kabir',
    isVacant: false,
    additionalChargeSeatId: null,
    immediateSupervisorSeatId: 'CABINET_GRS_CELL',
    esbIntegrationTier: 1,
  },
};

// =============================================================================
// Dhaka jurisdiction map — strict DNCC (North) & DSCC (South) area/ward routing.
// A grievance's GPS resolves to exactly one (cityCorporation, zone, ward) which
// drives strict isolation: DNCC officers never see DSCC complaints & vice versa.
// =============================================================================
export const GIS_JURISDICTIONS: GisJurisdiction[] = [
  // ---------------------------- DNCC (North) ----------------------------
  {
    jurisdictionCode: 'DNCC_WARD_14_MIRPUR',
    jurisdictionType: 'CITY_CORP_WARD',
    nameEn: 'DNCC Mirpur-10 (Ward-14)',
    nameBn: 'ডিএনসিসি মিরপুর-১০ (ওয়ার্ড-১৪)',
    bbsGeoCode: '302614',
    primarySeatId: 'ZEO_DNCC_ZONE_2',
    cityCorporation: 'DNCC',
    zone: 'Zone-4 (Mirpur)',
    ward: 'Ward-14',
    centerLat: 23.8069,
    centerLng: 90.3687,
    radiusMeters: 3500,
    polygonCoords: [
      [23.825, 90.35],
      [23.825, 90.388],
      [23.788, 90.388],
      [23.788, 90.35],
    ],
  },
  {
    jurisdictionCode: 'DNCC_WARD_01_UTTARA',
    jurisdictionType: 'CITY_CORP_WARD',
    nameEn: 'DNCC Uttara Sector 7–11 (Ward-01)',
    nameBn: 'ডিএনসিসি উত্তরা সেক্টর ৭-১১ (ওয়ার্ড-০১)',
    bbsGeoCode: '302601',
    primarySeatId: 'GRO_DNCC_HQ',
    cityCorporation: 'DNCC',
    zone: 'Zone-1 (Uttara)',
    ward: 'Ward-01',
    centerLat: 23.8759,
    centerLng: 90.3795,
    radiusMeters: 4500,
    polygonCoords: [
      [23.9, 90.355],
      [23.9, 90.41],
      [23.85, 90.41],
      [23.85, 90.355],
    ],
  },
  {
    jurisdictionCode: 'DNCC_WARD_19_GULSHAN',
    jurisdictionType: 'CITY_CORP_WARD',
    nameEn: 'DNCC Gulshan / Banani (Ward-19)',
    nameBn: 'ডিএনসিসি গুলশান / বনানী (ওয়ার্ড-১৯)',
    bbsGeoCode: '302619',
    primarySeatId: 'GRO_DNCC_HQ',
    cityCorporation: 'DNCC',
    zone: 'Zone-3 (Gulshan/Banani)',
    ward: 'Ward-19',
    centerLat: 23.7925,
    centerLng: 90.4043,
    radiusMeters: 3000,
    polygonCoords: [
      [23.81, 90.39],
      [23.81, 90.42],
      [23.775, 90.42],
      [23.775, 90.39],
    ],
  },
  {
    jurisdictionCode: 'DNCC_WARD_33_MOHAMMADPUR',
    jurisdictionType: 'CITY_CORP_WARD',
    nameEn: 'DNCC Mohammadpur (Ward-33)',
    nameBn: 'ডিএনসিসি মোহাম্মদপুর (ওয়ার্ড-৩৩)',
    bbsGeoCode: '302633',
    primarySeatId: 'GRO_DNCC_HQ',
    cityCorporation: 'DNCC',
    zone: 'Zone-5 (Mohammadpur)',
    ward: 'Ward-33',
    centerLat: 23.7601,
    centerLng: 90.3597,
    radiusMeters: 3000,
    polygonCoords: [
      [23.778, 90.345],
      [23.778, 90.375],
      [23.742, 90.375],
      [23.742, 90.345],
    ],
  },
  {
    jurisdictionCode: 'DNCC_WARD_21_BADDA',
    jurisdictionType: 'CITY_CORP_WARD',
    nameEn: 'DNCC Badda (Ward-21)',
    nameBn: 'ডিএনসিসি বাড্ডা (ওয়ার্ড-২১)',
    bbsGeoCode: '302621',
    primarySeatId: 'GRO_DNCC_HQ',
    cityCorporation: 'DNCC',
    zone: 'Zone-3 (Badda)',
    ward: 'Ward-21',
    centerLat: 23.7806,
    centerLng: 90.4258,
    radiusMeters: 3000,
    polygonCoords: [
      [23.798, 90.41],
      [23.798, 90.44],
      [23.763, 90.44],
      [23.763, 90.41],
    ],
  },
  // ---------------------------- DSCC (South) ----------------------------
  {
    jurisdictionCode: 'DSCC_WARD_15_DHANMONDI',
    jurisdictionType: 'CITY_CORP_WARD',
    nameEn: 'DSCC Dhanmondi (Ward-15)',
    nameBn: 'ডিএসসিসি ধানমন্ডি (ওয়ার্ড-১৫)',
    bbsGeoCode: '302715',
    primarySeatId: 'EXEC_ENG_DSCC_DHANMONDI',
    cityCorporation: 'DSCC',
    zone: 'Zone-1 (Dhanmondi/Shahbagh)',
    ward: 'Ward-15',
    centerLat: 23.7461,
    centerLng: 90.3742,
    radiusMeters: 3200,
    polygonCoords: [
      [23.762, 90.355],
      [23.762, 90.395],
      [23.728, 90.395],
      [23.728, 90.355],
    ],
  },
  {
    jurisdictionCode: 'DSCC_WARD_20_SHAHBAGH',
    jurisdictionType: 'CITY_CORP_WARD',
    nameEn: 'DSCC Shahbagh (Ward-20)',
    nameBn: 'ডিএসসিসি শাহবাগ (ওয়ার্ড-২০)',
    bbsGeoCode: '302720',
    primarySeatId: 'EXEC_ENG_DSCC_DHANMONDI',
    cityCorporation: 'DSCC',
    zone: 'Zone-1 (Shahbagh)',
    ward: 'Ward-20',
    centerLat: 23.7389,
    centerLng: 90.3958,
    radiusMeters: 2500,
    polygonCoords: [
      [23.752, 90.383],
      [23.752, 90.408],
      [23.726, 90.408],
      [23.726, 90.383],
    ],
  },
  {
    jurisdictionCode: 'DSCC_WARD_09_MOTIJHEEL',
    jurisdictionType: 'CITY_CORP_WARD',
    nameEn: 'DSCC Motijheel (Ward-09)',
    nameBn: 'ডিএসসিসি মতিঝিল (ওয়ার্ড-০৯)',
    bbsGeoCode: '302709',
    primarySeatId: 'EXEC_ENG_DSCC_DHANMONDI',
    cityCorporation: 'DSCC',
    zone: 'Zone-2 (Motijheel)',
    ward: 'Ward-09',
    centerLat: 23.7330,
    centerLng: 90.4172,
    radiusMeters: 2800,
    polygonCoords: [
      [23.747, 90.404],
      [23.747, 90.43],
      [23.72, 90.43],
      [23.72, 90.404],
    ],
  },
  {
    jurisdictionCode: 'DSCC_WARD_23_LALBAGH',
    jurisdictionType: 'CITY_CORP_WARD',
    nameEn: 'DSCC Lalbagh / Old Dhaka (Ward-23)',
    nameBn: 'ডিএসসিসি লালবাগ / পুরান ঢাকা (ওয়ার্ড-২৩)',
    bbsGeoCode: '302723',
    primarySeatId: 'EXEC_ENG_DSCC_DHANMONDI',
    cityCorporation: 'DSCC',
    zone: 'Zone-4 (Old Dhaka)',
    ward: 'Ward-23',
    centerLat: 23.7190,
    centerLng: 90.3880,
    radiusMeters: 2800,
    polygonCoords: [
      [23.733, 90.374],
      [23.733, 90.402],
      [23.705, 90.402],
      [23.705, 90.374],
    ],
  },
  {
    jurisdictionCode: 'DSCC_WARD_48_JATRABARI',
    jurisdictionType: 'CITY_CORP_WARD',
    nameEn: 'DSCC Jatrabari (Ward-48)',
    nameBn: 'ডিএসসিসি যাত্রাবাড়ী (ওয়ার্ড-৪৮)',
    bbsGeoCode: '302748',
    primarySeatId: 'EXEC_ENG_DSCC_DHANMONDI',
    cityCorporation: 'DSCC',
    zone: 'Zone-5 (Jatrabari)',
    ward: 'Ward-48',
    centerLat: 23.7104,
    centerLng: 90.4340,
    radiusMeters: 3200,
    polygonCoords: [
      [23.725, 90.42],
      [23.725, 90.448],
      [23.697, 90.448],
      [23.697, 90.42],
    ],
  },
  // ------------------- Non-Dhaka fallback (not isolated) -------------------
  {
    jurisdictionCode: 'SAVAR_UPAZILA_LGED',
    jurisdictionType: 'BBS_ADMIN',
    nameEn: 'Savar Upazila Administration & LGED Corridor',
    nameBn: 'সাভার উপজেলা প্রশাসন ও এলজিইডি করিডোর',
    bbsGeoCode: '302672',
    primarySeatId: 'EXEC_ENG_LGED_SAVAR',
    cityCorporation: 'OTHER',
    zone: 'Savar Upazila',
    ward: '—',
    centerLat: 23.8583,
    centerLng: 90.2667,
    radiusMeters: 6000,
    polygonCoords: [
      [23.895, 90.22],
      [23.895, 90.31],
      [23.82, 90.31],
      [23.82, 90.22],
    ],
  },
];

export function haversineDistanceMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function resolveGisJurisdiction(lat: number, lng: number): GisJurisdiction {
  let closest = GIS_JURISDICTIONS[0];
  let bestDist = Infinity;
  for (const j of GIS_JURISDICTIONS) {
    const d = haversineDistanceMeters(lat, lng, j.centerLat, j.centerLng);
    if (d < bestDist) {
      bestDist = d;
      closest = j;
    }
  }
  return closest;
}

/**
 * Dynamic Seat-Based Routing + Zero-Black-Hole Vacant Seat Fallback
 * Never binds tickets to individual human IDs permanently.
 */
export function resolveActiveDoptorSeat(targetSeatId: string): {
  resolvedSeat: DoptorSeat;
  fallbackNote: string | null;
} {
  const seat = DOPTOR_SEATS[targetSeatId] ?? DOPTOR_SEATS.CABINET_GRS_CELL;

  if (!seat.isVacant) {
    return { resolvedSeat: seat, fallbackNote: null };
  }

  // Fallback 1: Additional Charge Seat
  if (seat.additionalChargeSeatId && DOPTOR_SEATS[seat.additionalChargeSeatId]) {
    const chargeSeat = DOPTOR_SEATS[seat.additionalChargeSeatId];
    if (!chargeSeat.isVacant) {
      return {
        resolvedSeat: chargeSeat,
        fallbackNote: `Seat ${seat.doptorSeatId} is VACANT -> Auto-routed to Additional Charge (${chargeSeat.doptorSeatId}). HR vacancy alert triggered.`,
      };
    }
  }

  // Fallback 2: Immediate Supervisor Seat
  if (seat.immediateSupervisorSeatId && DOPTOR_SEATS[seat.immediateSupervisorSeatId]) {
    const supSeat = DOPTOR_SEATS[seat.immediateSupervisorSeatId];
    return {
      resolvedSeat: supSeat,
      fallbackNote: `Seat ${seat.doptorSeatId} is VACANT (no additional charge) -> Auto-escalated to Supervisor (${supSeat.doptorSeatId}).`,
    };
  }

  return {
    resolvedSeat: DOPTOR_SEATS.CABINET_GRS_CELL,
    fallbackNote: `Seat ${seat.doptorSeatId} is VACANT -> Escalated to Central Cabinet GRS Cell.`,
  };
}

/**
 * Resolve upward escalation seat in the chain of command
 */
export function getNextEscalationSeat(currentSeatId: string): DoptorSeat {
  const current = DOPTOR_SEATS[currentSeatId];
  if (current?.immediateSupervisorSeatId && DOPTOR_SEATS[current.immediateSupervisorSeatId]) {
    const { resolvedSeat } = resolveActiveDoptorSeat(current.immediateSupervisorSeatId);
    return resolvedSeat;
  }
  return DOPTOR_SEATS.CABINET_GRS_CELL;
}

/**
 * Resolve binding jurisdiction arbitrator based on admin geo scope
 */
export function resolveArbitratorSeat(adminGeoCode: string, isInterAgency: boolean): DoptorSeat {
  if (isInterAgency) {
    return DOPTOR_SEATS.DIV_COMM_DHAKA;
  }
  if (adminGeoCode === '302672') {
    return DOPTOR_SEATS.UNO_SAVAR;
  }
  return DOPTOR_SEATS.DC_DHAKA;
}
