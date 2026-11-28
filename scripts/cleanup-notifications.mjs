import pg from "pg";

const { Client } = pg;
const databaseUrl = process.env.DATABASE_URL;
const hasPostgresEnvironment = Boolean(
  process.env.PGHOST || process.env.PGDATABASE || process.env.PGUSER,
);

if (!databaseUrl && !hasPostgresEnvironment) {
  console.error("DATABASE_URL or PGHOST/PGDATABASE/PGUSER is required.");
  process.exit(1);
}

const client = new Client(databaseUrl ? { connectionString: databaseUrl } : {});

try {
  await client.connect();
  const result = await client.query(
    "select public.cleanup_expired_notifications() as deleted_count",
  );
  const deletedCount = result.rows[0]?.deleted_count ?? 0;

  console.log(`Expired notifications deleted: ${deletedCount}`);
} finally {
  await client.end();
}
