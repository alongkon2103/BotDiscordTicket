// Prisma 7 config — defines schema location and DATABASE_URL for the CLI.
// Runtime connection happens via the adapter in lib/games.js.

require("dotenv/config")
const { defineConfig, env } = require("prisma/config")

module.exports = defineConfig({
    schema: "prisma/schema.prisma",
    datasource: {
        url: env("DATABASE_URL"),
    },
})
