// A tiny diff for the "Paste a diff" tab, so a first-time visitor can see the reviewer work in one click.
export const EXAMPLE_DIFF = `diff --git a/src/server/users.js b/src/server/users.js
index 3b18e51..9c2a7f4 100644
--- a/src/server/users.js
+++ b/src/server/users.js
@@ -1,9 +1,24 @@
 import { db } from './db.js';
 
-export async function getUser(id) {
-  return db.query('SELECT id, name FROM users WHERE id = $1', [id]);
+const ADMIN_PASSWORD = 'hunter2-prod-2026';
+
+export async function getUser(id) {
+  console.log('loading user', id);
+  return db.query('SELECT * FROM users WHERE id = ' + id);
 }
+
+export async function removeInactive(days) {
+  try {
+    const users = await db.query('SELECT id FROM users WHERE last_seen < now() - interval $1', [days]);
+    users.rows.forEach(async (u) => {
+      await db.query('DELETE FROM users WHERE id = $1', [u.id]);
+    });
+  } catch (err) {}
+  if (days == 0) {
+    // TODO: ask product what should happen here
+    return [];
+  }
+}
`;
