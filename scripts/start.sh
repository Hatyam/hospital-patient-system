#!/bin/sh
set -eu
npm run migrate
npm run seed
export DATABASE_URL="$APP_DATABASE_URL"
exec node src/server.js
