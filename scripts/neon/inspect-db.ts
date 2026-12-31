/**
 * READ-ONLY inspection of a PostgreSQL database. Run only by
 * `scripts/neon.ts verify`, which generates the PostgreSQL Prisma client first
 * and passes DATABASE_URL through the environment.
 *
 * Every query is a SELECT on the system catalogs or _prisma_migrations, run
 * inside a transaction set to READ ONLY: PostgreSQL itself rejects any write.
 * Prints one JSON line after the marker below; never prints the connection.
 */
import { PrismaClient } from "@prisma/client";
import { JSON_MARKER } from "./db-structure";

async function main(): Promise<void> {
  const url = process.env.DATABASE_URL ?? "";
  if (!/^postgres(ql)?:\/\//i.test(url)) throw new Error("inspect-db: DATABASE_URL is not a PostgreSQL connection.");
  const db = new PrismaClient({ datasourceUrl: url });

  try {
    const result = await db.$transaction(
      async (tx) => {
        await tx.$executeRawUnsafe("SET TRANSACTION READ ONLY");
        const [mode] = await tx.$queryRawUnsafe<{ ro: string }[]>("SELECT current_setting('transaction_read_only') AS ro");
        if (mode?.ro !== "on") throw new Error("inspect-db: the transaction is not read-only; stopping.");

        const [server] = await tx.$queryRawUnsafe<{ database: string; version: string }[]>(
          "SELECT current_database()::text AS database, current_setting('server_version') AS version"
        );
        const tables = await tx.$queryRawUnsafe<{ name: string }[]>(
          "SELECT tablename::text AS name FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename"
        );
        const columns = await tx.$queryRawUnsafe<
          { table: string; name: string; type: string; nullable: boolean; default: string | null }[]
        >(`
          SELECT c.relname::text AS "table", a.attname::text AS name,
                 format_type(a.atttypid, a.atttypmod) AS type,
                 NOT a.attnotnull AS nullable,
                 pg_get_expr(d.adbin, d.adrelid) AS "default"
          FROM pg_attribute a
          JOIN pg_class c ON c.oid = a.attrelid
          JOIN pg_namespace n ON n.oid = c.relnamespace
          LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
          WHERE n.nspname = 'public' AND c.relkind = 'r' AND a.attnum > 0 AND NOT a.attisdropped
          ORDER BY c.relname, a.attnum`);
        const enums = await tx.$queryRawUnsafe<{ name: string; values: string[] }[]>(`
          SELECT t.typname::text AS name, array_agg(e.enumlabel::text ORDER BY e.enumsortorder) AS values
          FROM pg_type t
          JOIN pg_enum e ON e.enumtypid = t.oid
          JOIN pg_namespace n ON n.oid = t.typnamespace
          WHERE n.nspname = 'public'
          GROUP BY t.typname ORDER BY t.typname`);
        const indexes = await tx.$queryRawUnsafe<{ name: string; table: string; unique: boolean; columns: string[] }[]>(`
          SELECT i.relname::text AS name, t.relname::text AS "table", ix.indisunique AS "unique",
                 array_agg(a.attname::text ORDER BY k.ord) AS columns
          FROM pg_index ix
          JOIN pg_class i ON i.oid = ix.indexrelid
          JOIN pg_class t ON t.oid = ix.indrelid
          JOIN pg_namespace n ON n.oid = t.relnamespace
          CROSS JOIN LATERAL unnest(ix.indkey) WITH ORDINALITY AS k(attnum, ord)
          JOIN pg_attribute a ON a.attrelid = t.oid AND a.attnum = k.attnum
          WHERE n.nspname = 'public'
          GROUP BY i.relname, t.relname, ix.indisunique ORDER BY t.relname, i.relname`);
        const foreignKeys = await tx.$queryRawUnsafe<
          { name: string; table: string; columns: string[]; refTable: string; refColumns: string[]; onDelete: string; onUpdate: string }[]
        >(`
          SELECT con.conname::text AS name, cl.relname::text AS "table", ref.relname::text AS "refTable",
                 (SELECT array_agg(a.attname::text ORDER BY k.ord)
                    FROM unnest(con.conkey) WITH ORDINALITY AS k(attnum, ord)
                    JOIN pg_attribute a ON a.attrelid = con.conrelid AND a.attnum = k.attnum) AS columns,
                 (SELECT array_agg(a.attname::text ORDER BY k.ord)
                    FROM unnest(con.confkey) WITH ORDINALITY AS k(attnum, ord)
                    JOIN pg_attribute a ON a.attrelid = con.confrelid AND a.attnum = k.attnum) AS "refColumns",
                 con.confdeltype::text AS "onDelete", con.confupdtype::text AS "onUpdate"
          FROM pg_constraint con
          JOIN pg_class cl ON cl.oid = con.conrelid
          JOIN pg_class ref ON ref.oid = con.confrelid
          JOIN pg_namespace n ON n.oid = cl.relnamespace
          WHERE con.contype = 'f' AND n.nspname = 'public'
          ORDER BY cl.relname, con.conname`);
        const hasMigrationsTable = tables.some((t) => t.name === "_prisma_migrations");
        const migrations = hasMigrationsTable
          ? await tx.$queryRawUnsafe<
              {
                name: string;
                checksum: string;
                finishedAt: Date | null;
                rolledBackAt: Date | null;
                appliedSteps: number;
                hasLogs: boolean;
              }[]
            >(`
              SELECT migration_name AS name, checksum, finished_at AS "finishedAt",
                     rolled_back_at AS "rolledBackAt", applied_steps_count AS "appliedSteps",
                     (logs IS NOT NULL AND logs <> '') AS "hasLogs"
              FROM "_prisma_migrations" ORDER BY started_at`)
          : [];
        // Row counts, to show that nothing was seeded yet (counting reads only).
        const rowCounts: Record<string, number> = {};
        for (const { name } of tables) {
          if (name === "_prisma_migrations") continue;
          const [row] = await tx.$queryRawUnsafe<{ n: bigint }[]>(`SELECT count(*) AS n FROM "${name.replace(/"/g, "")}"`);
          rowCounts[name] = Number(row.n);
        }

        return {
          readOnly: mode.ro,
          server,
          tables: tables.map((t) => t.name),
          columns,
          enums: Object.fromEntries(enums.map((e) => [e.name, e.values])),
          indexes,
          foreignKeys,
          migrations,
          rowCounts,
        };
      },
      { timeout: 60_000, maxWait: 20_000 }
    );
    console.log(JSON_MARKER + JSON.stringify(result));
  } finally {
    await db.$disconnect();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
