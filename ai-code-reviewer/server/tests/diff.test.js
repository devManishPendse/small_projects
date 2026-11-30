import test from 'node:test';
import assert from 'node:assert/strict';
import { parseUnifiedDiff, mapLineToPosition, isLineInDiff, buildLineIndex, lineText, unquotePath, parseGitHeaderPaths } from '../diff.js';
import { SAMPLE_DIFF } from './helpers.js';

const BASIC = `diff --git a/src/app.js b/src/app.js
index 1111111..2222222 100644
--- a/src/app.js
+++ b/src/app.js
@@ -1,5 +1,6 @@
 import x from 'x';
-const a = 1;
+const a = 2;
+const b = 3;
 
 export default a;
 // end
@@ -20,3 +21,4 @@ function tail() {
   one();
+  two();
   three();
 }
`;

test('parses hunks, line numbers and counts', () => {
  const [file] = parseUnifiedDiff(BASIC);
  assert.equal(file.path, 'src/app.js');
  assert.equal(file.status, 'modified');
  assert.equal(file.hunks.length, 2);
  assert.equal(file.additions, 3);
  assert.equal(file.deletions, 1);
  const h1 = file.hunks[0];
  assert.deepEqual([h1.oldStart, h1.oldLines, h1.newStart, h1.newLines], [1, 5, 1, 6]);
  const lines = h1.lines.map((l) => [l.type, l.oldNo, l.newNo]);
  assert.deepEqual(lines, [
    ['context', 1, 1],
    ['del', 2, null],
    ['add', null, 2],
    ['add', null, 3],
    ['context', 3, 4],
    ['context', 4, 5],
    ['context', 5, 6],
  ]);
  assert.equal(file.hunks[1].section, 'function tail() {');
  assert.equal(file.hunks[1].lines[1].newNo, 22);
});

test('positions count from the first @@ and continue through later hunk headers', () => {
  const [file] = parseUnifiedDiff(BASIC);
  assert.equal(file.hunks[0].position, 0);
  assert.equal(file.hunks[0].lines[0].position, 1);
  assert.equal(file.hunks[0].lines[6].position, 7);
  assert.equal(file.hunks[1].position, 8); // second @@ header occupies a position
  assert.equal(file.hunks[1].lines[0].position, 9);
  assert.equal(file.hunks[1].lines[1].position, 10);
});

test('maps new-side line numbers to diff positions (and rejects lines outside the diff)', () => {
  const [file] = parseUnifiedDiff(BASIC);
  assert.equal(mapLineToPosition(file, 2), 3); // "+const a = 2;"
  assert.equal(mapLineToPosition(file, 3), 4);
  assert.equal(mapLineToPosition(file, 22), 10);
  assert.equal(mapLineToPosition(file, 10), null); // between hunks
  assert.equal(mapLineToPosition(file, 0), null);
  assert.equal(mapLineToPosition(file, 'x'), null);
  assert.equal(mapLineToPosition(file, 999), null);
  assert.equal(lineText(file, 3), 'const b = 3;');
});

test('LEFT side maps old line numbers (deleted lines only exist on the left)', () => {
  const [file] = parseUnifiedDiff(BASIC);
  assert.equal(mapLineToPosition(file, 2, 'LEFT'), 2); // "-const a = 1;"
  assert.equal(mapLineToPosition(file, 2, 'RIGHT'), 3);
  assert.equal(buildLineIndex(file).left.get(2).type, 'del');
});

test('added, deleted and renamed files', () => {
  const diff = `diff --git a/new.txt b/new.txt
new file mode 100644
index 0000000..e69de29
--- /dev/null
+++ b/new.txt
@@ -0,0 +1,2 @@
+hello
+world
diff --git a/old.txt b/old.txt
deleted file mode 100644
index e69de29..0000000
--- a/old.txt
+++ /dev/null
@@ -1,1 +0,0 @@
-bye
diff --git a/a.js b/b/c.js
similarity index 88%
rename from a.js
rename to b/c.js
index 1..2 100644
--- a/a.js
+++ b/b/c.js
@@ -1 +1 @@
-x
+y
`;
  const [added, deleted, renamed] = parseUnifiedDiff(diff);
  assert.equal(added.status, 'added');
  assert.equal(added.oldPath, null);
  assert.equal(added.hunks[0].lines[1].newNo, 2);
  assert.equal(deleted.status, 'deleted');
  assert.equal(deleted.path, 'old.txt');
  assert.equal(deleted.additions, 0);
  assert.equal(renamed.status, 'renamed');
  assert.equal(renamed.oldPath, 'a.js');
  assert.equal(renamed.path, 'b/c.js');
  assert.equal(renamed.similarity, 88);
  assert.equal(mapLineToPosition(renamed, 1), 2);
  assert.equal(isLineInDiff([added, deleted, renamed], 'b/c.js', 1), true);
  assert.equal(isLineInDiff([added, deleted, renamed], 'a.js', 1), false);
});

test('pure rename without content change has no hunks', () => {
  const [f] = parseUnifiedDiff('diff --git a/x.js b/y.js\nsimilarity index 100%\nrename from x.js\nrename to y.js\n');
  assert.equal(f.status, 'renamed');
  assert.equal(f.hunks.length, 0);
  assert.equal(f.path, 'y.js');
});

test('binary files are flagged and have no hunks', () => {
  const diff = `diff --git a/logo.png b/logo.png
index 1..2 100644
Binary files a/logo.png and b/logo.png differ
diff --git a/a.txt b/a.txt
index 1..2 100644
--- a/a.txt
+++ b/a.txt
@@ -1 +1 @@
-a
+b
`;
  const files = parseUnifiedDiff(diff);
  assert.equal(files.length, 2);
  assert.equal(files[0].binary, true);
  assert.equal(files[0].hunks.length, 0);
  assert.equal(files[1].binary, false);
  assert.equal(files[1].additions, 1);
});

test('"\\ No newline at end of file" is attached to the previous line and occupies a position', () => {
  const diff = `diff --git a/f b/f
--- a/f
+++ b/f
@@ -1,2 +1,2 @@
 keep
-old
\\ No newline at end of file
+new
\\ No newline at end of file
`;
  const [f] = parseUnifiedDiff(diff);
  const lines = f.hunks[0].lines;
  assert.equal(lines.length, 3);
  assert.equal(lines[1].noNewline, true);
  assert.equal(lines[2].noNewline, true);
  assert.equal(f.additions, 1);
  assert.equal(f.deletions, 1);
  // keep=1, old=2, marker=3, new=4, marker=5
  assert.equal(lines[1].position, 2);
  assert.equal(lines[2].position, 4);
  assert.equal(f.hunks[0].endPosition, 5);
});

test('a deleted line whose text starts with "-- " is not mistaken for a file header', () => {
  const diff = `diff --git a/q.sql b/q.sql
--- a/q.sql
+++ b/q.sql
@@ -1,3 +1,2 @@
 select 1;
--- comment
 select 2;
`;
  const files = parseUnifiedDiff(diff);
  assert.equal(files.length, 1);
  assert.equal(files[0].deletions, 1);
  assert.equal(files[0].hunks[0].lines[1].text, '-- comment');
});

test('plain `diff -u` without git headers and CRLF input', () => {
  const diff = '--- a/one.txt\t2026-01-01\r\n+++ b/one.txt\t2026-01-02\r\n@@ -1 +1 @@\r\n-a\r\n+b\r\n--- two.txt\r\n+++ two.txt\r\n@@ -1 +1,2 @@\r\n x\r\n+y\r\n';
  const files = parseUnifiedDiff(diff);
  assert.deepEqual(files.map((f) => f.path), ['one.txt', 'two.txt']);
  assert.equal(files[0].hunks[0].lines[1].text, 'b');
  assert.equal(files[1].additions, 1);
});

test('quoted paths with escapes and spaces', () => {
  assert.equal(unquotePath('"caf\\303\\251 \\"x\\".txt"'), 'café "x".txt');
  assert.deepEqual(parseGitHeaderPaths('a/my file.txt b/my file.txt'), ['my file.txt', 'my file.txt']);
  assert.deepEqual(parseGitHeaderPaths('"a/caf\\303\\251.txt" "b/caf\\303\\251.txt"'), ['café.txt', 'café.txt']);
  const [f] = parseUnifiedDiff('diff --git "a/sp ace.txt" "b/sp ace.txt"\n--- "a/sp ace.txt"\n+++ "b/sp ace.txt"\n@@ -1 +1 @@\n-a\n+b\n');
  assert.equal(f.path, 'sp ace.txt');
});

test('empty or non-diff input yields no files; a truncated hunk is reported, not thrown', () => {
  assert.deepEqual(parseUnifiedDiff(''), []);
  assert.deepEqual(parseUnifiedDiff('hello world\nnot a diff'), []);
  assert.deepEqual(parseUnifiedDiff(null), []);
  const [f] = parseUnifiedDiff('diff --git a/x b/x\n--- a/x\n+++ b/x\n@@ -1,5 +1,5 @@\n a\n+b\ngarbage\n');
  assert.ok(f.warnings.length > 0);
});

test('parses the bundled sample diff completely', () => {
  const files = parseUnifiedDiff(SAMPLE_DIFF);
  assert.equal(files.length, 9);
  const byPath = Object.fromEntries(files.map((f) => [f.path, f]));
  assert.equal(byPath['src/utils/format.js'].status, 'renamed');
  assert.equal(byPath['src/utils/format.js'].oldPath, 'src/utils/fmt.js');
  assert.equal(byPath['public/img/logo.png'].binary, true);
  assert.equal(byPath['src/services/coupons.js'].status, 'added');
  assert.equal(byPath['.env.example'].hunks[0].lines.some((l) => l.noNewline), true);
});
