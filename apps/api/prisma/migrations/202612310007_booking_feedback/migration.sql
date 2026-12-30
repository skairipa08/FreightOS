CREATE TABLE "BookingFeedback" (
    "bookingId" UUID NOT NULL REFERENCES "TransportBooking"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    "fromCarrier" BOOLEAN NOT NULL,
    "actorId" UUID NOT NULL,
    "score" SMALLINT NOT NULL CHECK ("score" BETWEEN 1 AND 5),
    "comment" VARCHAR(500),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY ("bookingId", "fromCarrier")
);
CREATE UNIQUE INDEX "BookingFeedback_bookingId_actorId_key" ON "BookingFeedback"("bookingId", "actorId");
