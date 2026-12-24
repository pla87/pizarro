BEGIN;

-- Avisos de asignación a la espera (unos segundos, por si la asignación se corrige). Tabla nueva: la versión anterior la
-- ignora y sigue avisando al momento.
CREATE TABLE "PendingAssignedNotice" (
    "taskId" TEXT NOT NULL,
    "batchId" TEXT NOT NULL,
    "position" INTEGER NOT NULL DEFAULT 0,
    "fromId" TEXT,
    "actorId" TEXT,
    "bucketKey" TEXT,
    "bucketLimit" INTEGER,
    "sendAfter" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "claimedAt" TIMESTAMP(3),

    CONSTRAINT "PendingAssignedNotice_pkey" PRIMARY KEY ("taskId")
);

CREATE INDEX "PendingAssignedNotice_sendAfter_idx" ON "PendingAssignedNotice"("sendAfter");
CREATE INDEX "PendingAssignedNotice_batchId_idx" ON "PendingAssignedNotice"("batchId");
CREATE INDEX "PendingAssignedNotice_actorId_idx" ON "PendingAssignedNotice"("actorId");

ALTER TABLE "PendingAssignedNotice" ADD CONSTRAINT "PendingAssignedNotice_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "Task"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PendingAssignedNotice" ADD CONSTRAINT "PendingAssignedNotice_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

COMMIT;
