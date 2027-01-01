# syntax=docker/dockerfile:1
FROM node:22.24.0-bookworm-slim AS node-base
WORKDIR /app
RUN chown node:node /app
USER node

FROM node-base AS manifests
COPY --chown=node:node package.json package-lock.json ./
COPY --chown=node:node apps/frontend/package.json apps/frontend/package.json
COPY --chown=node:node apps/backend/package.json apps/backend/package.json
COPY --chown=node:node apps/shared/package.json apps/shared/package.json

FROM manifests AS development
RUN npm ci --include=optional --no-audit --no-fund
COPY --chown=node:node . .

FROM development AS build
RUN npm run build

FROM manifests AS production-dependencies
ENV NODE_ENV=production
RUN npm ci --omit=dev --workspace=apps/backend --workspace=apps/shared --include-workspace-root --no-audit --no-fund

FROM node-base AS backend
ENV NODE_ENV=production
ENV PORT=3000
COPY --from=production-dependencies /app/node_modules ./node_modules
COPY --from=manifests /app/package.json ./package.json
COPY --from=manifests /app/apps/backend/package.json ./apps/backend/package.json
COPY --from=manifests /app/apps/shared/package.json ./apps/shared/package.json
COPY --from=build /app/apps/backend/dist ./apps/backend/dist
COPY --from=build /app/apps/shared/dist ./apps/shared/dist
COPY --from=development /app/lib ./lib
COPY --from=development /app/database/migrations ./database/migrations
COPY --from=development /app/scripts/SetupNotifications.mjs /app/scripts/SetupTicketDates.mjs /app/scripts/SetupAgile.mjs /app/scripts/SetupViews.mjs /app/scripts/SetupWorkflows.mjs /app/scripts/SetupProjectTools.mjs /app/scripts/SetupCollaboration.mjs /app/scripts/SetupExperience.mjs /app/scripts/SetupProduction.mjs /app/scripts/SetupPersonal.mjs /app/scripts/SetupIntegrations.mjs /app/scripts/SetupOrganizations.mjs /app/scripts/SetupSpaceWorkflows.mjs /app/scripts/SetupGithubIssues.mjs /app/scripts/SetupRequestForms.mjs /app/scripts/SetupRequestGovernance.mjs /app/scripts/SetupServiceDesk.mjs /app/scripts/SetupCustomerCommunication.mjs /app/scripts/SetupServiceOperations.mjs /app/scripts/SetupIncidentManagement.mjs /app/scripts/SetupAssetInventory.mjs /app/scripts/SetupChangeRelease.mjs /app/scripts/SetupPortfolioResources.mjs /app/scripts/SetupKnowledgeManagement.mjs /app/scripts/SetupEnterpriseSecurity.mjs ./scripts/
EXPOSE 3000
CMD ["node", "apps/backend/dist/index.js"]

FROM backend AS tools
COPY --from=development /app/scripts/DemoNotifications.mjs /app/scripts/NotificationFixture.mjs /app/scripts/TestNotifications.mjs /app/scripts/TestAuth.mjs /app/scripts/TestTicketDetail.mjs /app/scripts/TestTasks.mjs /app/scripts/TestSeminar.mjs /app/scripts/TestGoogle.mjs /app/scripts/TestAgile.mjs /app/scripts/TestProductivity.mjs /app/scripts/TestWorkflows.mjs /app/scripts/TestProjectTools.mjs /app/scripts/TestCollaboration.mjs /app/scripts/TestExperience.mjs /app/scripts/TestProduction.mjs /app/scripts/TestPersonal.mjs /app/scripts/TestIntegrations.mjs /app/scripts/TestOrganizations.mjs /app/scripts/TestSpaceWorkflows.mjs /app/scripts/TestGithubIssues.mjs /app/scripts/TestRequestForms.mjs /app/scripts/TestRequestGovernance.mjs /app/scripts/TestServiceDesk.mjs /app/scripts/TestCustomerCommunication.mjs /app/scripts/TestServiceOperations.mjs /app/scripts/TestIncidentManagement.mjs /app/scripts/TestAssetInventory.mjs /app/scripts/TestChangeRelease.mjs /app/scripts/TestPortfolioResources.mjs /app/scripts/TestKnowledgeManagement.mjs /app/scripts/TestEnterpriseSecurity.mjs /app/scripts/TestRuntime.mjs /app/scripts/SeedSeminar.mjs ./scripts/

FROM nginx:1.28-alpine AS frontend
COPY docker/nginx/nginx.conf /etc/nginx/nginx.conf
COPY --from=build /app/apps/frontend/dist /usr/share/nginx/html
USER nginx
EXPOSE 8080
ENTRYPOINT ["nginx", "-g", "daemon off;"]
CMD []

# Default image for Railway: one public HTTPS endpoint, no second frontend service.
# Compose continues selecting explicit backend, frontend, development and tools targets.
FROM backend AS cloud
ENV TM_SERVE_FRONTEND=true
ENV TRUST_PROXY=1
ENV TZ=Asia/Ho_Chi_Minh
COPY --from=build /app/apps/frontend/dist ./apps/frontend/dist
COPY --from=development /app/scripts/PrepareCloud.mjs ./scripts/PrepareCloud.mjs
CMD ["sh", "-ec", "if [ -z \"${APP_PUBLIC_URL:-}\" ] && [ -n \"${RAILWAY_PUBLIC_DOMAIN:-}\" ]; then export APP_PUBLIC_URL=\"https://${RAILWAY_PUBLIC_DOMAIN}\"; fi; node scripts/PrepareCloud.mjs; exec node apps/backend/dist/index.js"]
