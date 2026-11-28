-- Peticiones de acceso a un proyecto (v1.80). Solo añade: una tabla nueva y el valor ACCESS_REQUEST del enum
-- "NotificationType" (expandir: esta versión no lo escribe, lo usará la siguiente). La versión anterior no lee la tabla
-- y sigue funcionando sobre la base migrada.
BEGIN;
ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'ACCESS_REQUEST';

CREATE TABLE "ProjectAccessRequest" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "taskId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ProjectAccessRequest_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ProjectAccessRequest_projectId_userId_key" ON "ProjectAccessRequest"("projectId", "userId");
CREATE INDEX "ProjectAccessRequest_projectId_idx" ON "ProjectAccessRequest"("projectId");

ALTER TABLE "ProjectAccessRequest" ADD CONSTRAINT "ProjectAccessRequest_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ProjectAccessRequest" ADD CONSTRAINT "ProjectAccessRequest_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
COMMIT;
