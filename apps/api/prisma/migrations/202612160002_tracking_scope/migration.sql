ALTER TABLE "CustomerTrackingLink" ADD COLUMN "bookingId" UUID REFERENCES "TransportBooking"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE INDEX "CustomerTrackingLink_bookingId_idx" ON "CustomerTrackingLink"("bookingId");
