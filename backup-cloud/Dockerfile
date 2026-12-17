# Synthetic staging preflight only. Image must be reviewed and pinned to a verified digest
# before the first live Cloud Run build. No secrets or source data copied into image.
FROM node:24-slim
WORKDIR /app
COPY --chown=node:node google-rest.mjs preflight.mjs ./
USER node
ENV NODE_ENV=production
CMD ["node","/app/preflight.mjs"]
