/**
 * Executable Prisma seed (`npm run db:seed`, needs DATABASE_URL).
 *
 * Seeds:
 *  - Department catalog + DoptorSeat catalog (derived from the in-code organogram)
 *  - All RBAC demo accounts incl. the Dhaka DNCC & DSCC jurisdiction officers,
 *    carrying cityCorporation / zone / ward for strict-isolation testing.
 *
 * Sample grievances are persisted automatically on the first server boot that
 * has a DATABASE_URL (the in-memory seed set is written through to Postgres),
 * so they are not duplicated here.
 */
import { PrismaClient } from '@prisma/client';
import { DOPTOR_SEATS } from '../src/server/organogram.ts';
import { ACCOUNT_REGISTRY } from '../src/server/authService.ts';

const prisma = new PrismaClient();

async function main() {
  const seats = Object.values(DOPTOR_SEATS);
  const validSeatIds = new Set(seats.map((s) => s.doptorSeatId));

  // 1. Departments (one per distinct directorate code).
  const deptCodes = new Map<string, string>();
  for (const s of seats) deptCodes.set(s.directorateCode, s.ministryCode);
  for (const [code, ministry] of deptCodes) {
    await prisma.department.upsert({
      where: { code },
      update: {},
      create: { code, name: code, ministry: ministry || code },
    });
  }
  console.log(`[seed] departments: ${deptCodes.size}`);

  // 2. Seats.
  for (const s of seats) {
    await prisma.doptorSeat.upsert({
      where: { doptorSeatId: s.doptorSeatId },
      update: { isVacant: s.isVacant, incumbentOfficerName: s.incumbentOfficerName },
      create: {
        doptorSeatId: s.doptorSeatId,
        doptorOfficeId: s.doptorOfficeId,
        departmentCode: s.directorateCode,
        designationTitleEn: s.designationTitleEn,
        designationTitleBn: s.designationTitleBn,
        roleLevel: s.roleLevel,
        adminGeoCode: s.adminGeoCode,
        incumbentOfficerName: s.incumbentOfficerName,
        isVacant: s.isVacant,
        additionalChargeSeatId: s.additionalChargeSeatId,
        immediateSupervisorSeatId: s.immediateSupervisorSeatId,
      },
    });
  }
  console.log(`[seed] seats: ${seats.length}`);

  // 3. Accounts (incl. Dhaka DNCC/DSCC jurisdiction officers).
  for (const a of ACCOUNT_REGISTRY) {
    // Guard FK: only attach a seat the catalog actually contains.
    const seatId = a.doptorSeatId && validSeatIds.has(a.doptorSeatId) ? a.doptorSeatId : null;
    await prisma.user.upsert({
      where: { userId: a.userId },
      update: {
        fullName: a.displayName,
        role: a.role,
        doptorSeatId: seatId,
        isVerified: a.isVerified,
        cityCorporation: a.cityCorporation ?? null,
        zone: a.zone ?? null,
        ward: a.ward ?? null,
      },
      create: {
        userId: a.userId,
        ekidHash: a.ekid,
        fullName: a.displayName,
        phone: a.phone,
        email: a.email,
        nidHash: a.nidHash,
        role: a.role,
        departmentCode: a.department,
        doptorSeatId: seatId,
        employeeId: a.employeeId,
        isVerified: a.isVerified,
        accountStatus: a.accountStatus,
        citizenUctHash: a.citizenUctHash,
        passwordHash: a.passwordHash,
        cityCorporation: a.cityCorporation ?? null,
        zone: a.zone ?? null,
        ward: a.ward ?? null,
      },
    });
  }
  console.log(`[seed] accounts: ${ACCOUNT_REGISTRY.length}`);
  console.log('[seed] done.');
}

main()
  .catch((err) => {
    console.error('[seed] failed:', err);
    process.exit(1);
  })
  .finally(() => {
    void prisma.$disconnect();
  });
