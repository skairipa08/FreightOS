ALTER TYPE "Role" ADD VALUE 'DRIVER' BEFORE 'VIEWER';
ALTER TYPE "InvitationRole" ADD VALUE 'DRIVER' BEFORE 'VIEWER';
ALTER TABLE "OrganizationMembership" ADD COLUMN "driverId" UUID;
CREATE UNIQUE INDEX "OrganizationMembership_organizationId_driverId_key" ON "OrganizationMembership"("organizationId","driverId");
ALTER TABLE "OrganizationMembership" ADD CONSTRAINT "OrganizationMembership_organizationId_driverId_fkey"
  FOREIGN KEY ("organizationId","driverId") REFERENCES "Driver"("organizationId","id") ON DELETE RESTRICT ON UPDATE NO ACTION;
