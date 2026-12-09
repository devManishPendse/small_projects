// Plain-English glossary entries, selected by regexes that run against the user's code.
// `simple` is used for ELI5, `def` for everything else. adv=true marks terms that experts still care about.

const g = (term, test, simple, def, opts = {}) => ({ term, test, simple, def, langs: opts.langs ?? null, adv: Boolean(opts.adv) });
const JS = ['javascript', 'typescript'];

// `[x for x in xs]`: checked with indexOf/slices instead of one regex, because nested bounded quantifiers around
// repeated `for`/`in` words backtrack polynomially on adversarial input.
const LIST_COMP_MAX = 300;
const listComprehension = {
  test(code) {
    for (let p = code.indexOf('['); p !== -1; p = code.indexOf('[', p + 1)) {
      const inner = code.slice(p + 1, p + 1 + LIST_COMP_MAX).split(/[\]\n]/, 1)[0];
      const f = inner.search(/\bfor\b/);
      if (f > 0 && /\bin\b/.test(inner.slice(f + 3)) && code[p + 1 + inner.length] === ']') return true;
    }
    return false;
  },
};

export const GLOSSARY = [
  // ---------- JavaScript / TypeScript ----------
  g('closure', /return\s+(async\s+)?(function|\([^)]*\)\s*=>|[\w$]+\s*=>)/, 'A little helper that remembers things from the place where it was made, like a kid who remembers the rules of the house they grew up in.', 'A function that keeps access to the variables of the scope where it was created, even after that scope has finished running.', { langs: [...JS, 'python'], adv: true }),
  g('debounce', /debounce/i, 'Waiting until someone stops pressing a button before doing the thing.', 'A technique that delays running a function until a quiet period has passed since the last call. Useful for search boxes and resize handlers.', { langs: JS }),
  g('callback', /\(\s*(\([^)]{0,120}\)|[\w$]+)\s*=>|,\s*function\s*\(/, 'A job you hand to someone else and say "do this when you are ready".', 'A function passed as an argument so that other code can call it later (for example after a click or a timer).', { langs: JS }),
  g('arrow function', /=>/, 'A short way to write a tiny function.', 'A compact function syntax (`(a) => a + 1`). It does not have its own `this`.', { langs: JS }),
  g('async / await', /\basync\b|\bawait\b/, 'A way to say "wait here until the slow thing is finished" without freezing everything else.', '`async` marks a function that returns a Promise; `await` pauses that function until a Promise settles, without blocking the rest of the program.', { langs: [...JS, 'python', 'csharp', 'rust'] }),
  g('Promise', /\bPromise\b|\.then\(/, 'A promise that a result will arrive later, like a buzzer at a restaurant.', 'An object that represents a value that is not available yet and will either resolve with a result or reject with an error.', { langs: JS }),
  g('destructuring', /\b(const|let|var)\s*[\[{][^=]*[\]}]\s*=/, 'Unpacking a box and putting each item in its own labelled spot.', 'Syntax that pulls values out of arrays or objects into separate variables in one statement.', { langs: JS }),
  g('spread / rest (...)', /\.\.\.[\w$]/, 'Three dots mean "all the rest" or "spread them out".', 'The `...` syntax collects remaining arguments into an array (rest) or expands an array/object into individual items (spread).', { langs: JS }),
  g('template literal', /`[^`]*\$\{/, 'A sentence with blanks that get filled in automatically.', 'A backtick string that can embed expressions with `${...}` and span several lines.', { langs: JS }),
  g('event listener', /addEventListener|\.on\(['"]/, 'A guard waiting for a doorbell, who does something when it rings.', 'A function registered to run whenever a specific event (click, input, keypress...) happens on an element.', { langs: JS }),
  g('DOM', /\bdocument\.|querySelector|getElementById/, 'The web page turned into a tree of pieces the code can touch.', 'The Document Object Model: the browser\'s in-memory tree of the page that JavaScript can read and change.', { langs: JS }),
  g('optional chaining (?.)', /\?\.[\w$\[(]/, 'Asking "is it there?" before reaching in.', '`a?.b` returns undefined instead of throwing when `a` is null or undefined.', { langs: JS }),
  g('nullish coalescing (??)', /\?\?(?!=)/, 'Use this value, but if it is missing, use that one instead.', '`a ?? b` returns `b` only when `a` is null or undefined (unlike `||`, which also replaces 0 and empty strings).', { langs: JS }),
  g('AbortController', /AbortController|AbortSignal/, 'A cancel button for something that is already running.', 'A browser/Node API that lets you cancel in-flight work such as `fetch` requests via its `signal`.', { langs: JS, adv: true }),
  g('React hook', /\buse(State|Effect|Ref|Memo|Callback|Context|Reducer)\(|\bfunction\s+use[A-Z]/, 'Special helpers that let a screen piece remember things and react to changes.', 'A function whose name starts with `use` that lets function components keep state and run side effects. Hooks must be called in the same order on every render.', { langs: JS }),
  g('useState', /useState\(/, 'A memory slot for a screen piece; when you change it, the screen updates.', 'Returns `[value, setValue]`. Calling `setValue` stores a new value and re-renders the component.', { langs: JS }),
  g('useEffect', /useEffect\(/, 'Instructions to run after the screen has updated, plus how to clean up afterwards.', 'Runs side effects (fetching, subscriptions, timers) after render. The dependency array controls when it re-runs, and the returned function cleans up.', { langs: JS }),
  g('dependency array', /useEffect\([\s\S]*?\},?\s*\[[^\]]*\]\s*\)/, 'The list of things to watch; when one changes, do the job again.', 'The second argument of useEffect/useMemo/useCallback. React re-runs the effect only when a listed value has changed.', { langs: JS, adv: true }),
  g('event loop', /setTimeout|setInterval|\bawait\b/, 'A single helper who does one thing at a time, but swaps quickly between jobs.', 'JavaScript runs on one thread; timers and finished I/O are queued and run by the event loop when the call stack is empty.', { langs: JS, adv: true }),
  g('module (import / export)', /^\s*(import\s.+from|export\s)/m, 'Sharing tools between files, like lending a toy to a friend.', 'ES modules let one file `export` values and another `import` them.', { langs: JS }),
  g('type annotation', /:\s*(string|number|boolean|void|unknown|any|never)\b|\binterface\s+\w+/, 'A label saying what kind of thing a variable holds.', 'TypeScript syntax that declares the type of a value so mistakes are caught before the code runs.', { langs: ['typescript'] }),

  // ---------- Python ----------
  g('decorator', /^\s*@\w+/m, 'A wrapper you put around a function to give it a superpower.', 'A function that takes another function and returns an enhanced version of it. Applied with `@name` above a `def`.', { langs: ['python'] }),
  g('closure', /def\s+\w+\([^)]*\):[\s\S]*\n\s+def\s+\w+/, 'A little helper that remembers things from the place where it was made.', 'An inner function that keeps access to variables of the enclosing function after the outer one has returned.', { langs: ['python'], adv: true }),
  g('*args / **kwargs', /\*\*?(args|kwargs)\b/, 'A way to say "I will accept any extras you hand me".', '`*args` collects extra positional arguments in a tuple; `**kwargs` collects extra keyword arguments in a dict.', { langs: ['python'] }),
  g('f-string', /\bf["']/, 'A sentence with blanks that Python fills in for you.', 'A string prefixed with `f` that evaluates `{expressions}` inside it.', { langs: ['python'] }),
  g('list comprehension', listComprehension, 'Building a list in one line, like stamping out cookies.', 'A compact expression that builds a list by looping and optionally filtering: `[x*2 for x in xs if x > 0]`.', { langs: ['python'] }),
  g('generator', /\byield\b/, 'A machine that hands you one item at a time instead of the whole pile.', 'A function using `yield` that produces values lazily, one per iteration, keeping its state between them.', { langs: ['python'], adv: true }),
  g('context manager (with)', /^\s*with\s+.+:/m, 'Borrow something and automatically give it back when you are done.', 'The `with` statement guarantees setup and cleanup (closing files, releasing locks) even if an error happens.', { langs: ['python'] }),
  g('exception handling', /\btry\s*:|\bexcept\b|\bcatch\s*\(|\bcatch\s*\{|\brescue\b/, 'A plan for what to do when something goes wrong.', 'try/except (or try/catch) blocks run risky code and let you respond to errors instead of crashing.', {}),
  g('docstring', /"""[\s\S]*?"""/, 'A note written inside the function explaining what it is for.', 'A string literal as the first statement of a function, class or module that documents it.', { langs: ['python'] }),
  g('lambda', /\blambda\b/, 'A tiny nameless function.', 'An anonymous single-expression function: `lambda x: x + 1`.', { langs: ['python'] }),
  g('type hints', /def\s+\w+\([^)]*:\s*\w+|->\s*\w+/, 'Labels that say what kind of thing goes in and comes out.', 'Optional annotations such as `x: int` and `-> str` that document types and help tools catch mistakes.', { langs: ['python'] }),
  g('ellipsis (...)', /^\s*\.\.\.\s*$/m, 'A placeholder meaning "something goes here".', 'In Python `...` is a literal that is often used as a stub body for a function that is not written yet.', { langs: ['python'] }),

  // ---------- Java / C# / C-family ----------
  g('class', /\bclass\s+\w+/, 'A blueprint for making things of the same kind.', 'A template that bundles data (fields) and behaviour (methods) for creating objects.', { langs: ['java', 'csharp', 'cpp', 'javascript', 'typescript', 'python'] }),
  g('interface', /\binterface\s+\w+/, 'A list of promises a class must keep.', 'A contract that lists methods a class must provide without saying how.', { langs: ['java', 'csharp', 'typescript', 'go'] }),
  g('generics', /\b(List|ArrayList|Map|HashMap|Set|Optional|Task|IEnumerable|Vec|Option|Result)<[^>]+>/, 'A box that can hold any one kind of thing you choose.', 'Type parameters (`List<String>`) that let one class or function work with many types while staying type-safe.', { langs: ['java', 'csharp', 'cpp', 'rust', 'typescript'] }),
  g('annotation', /^\s*@(Override|Autowired|Test|Deprecated|Entity)/m, 'A sticky note on code that tools can read.', 'Metadata attached to code with `@Name` that frameworks and the compiler interpret.', { langs: ['java'] }),
  g('LINQ', /\.(Where|Select|OrderBy|GroupBy|FirstOrDefault|Any|ToList)\(/, 'Asking questions about a list in a natural way.', 'Language Integrated Query: chainable methods for filtering, projecting and sorting collections.', { langs: ['csharp'] }),
  g('Task (async)', /\bTask\b|\basync\s+Task/, 'A promise that some work will finish later.', 'Represents an asynchronous operation in .NET; use `await` to get its result.', { langs: ['csharp'] }),
  g('property (get/set)', /\{\s*get;\s*(private\s+)?(set;|init;)?\s*\}/, 'A field with a doorman that controls reading and writing.', 'A member with accessor methods that look like a field to callers.', { langs: ['csharp'] }),
  g('null / None', /\bnull\b|\bnullptr\b|\bNone\b/, 'A box that is empty. Opening it by mistake causes a crash.', 'A reference that points to nothing. Dereferencing it throws (or crashes) unless you check first.', { langs: ['java', 'csharp', 'cpp', 'c', 'javascript', 'typescript', 'python'] }),
  g('pointer', /\*\w+|&\w+/, 'A note saying where something lives, rather than the thing itself.', 'A value holding a memory address. `*p` reads the thing it points to; `&x` gets the address of x.', { langs: ['go', 'c', 'cpp', 'rust'], adv: true }),
  g('ownership / borrowing', /&mut\s|\blet\s+mut\b|&\w+/, 'Only one person can hold the toy at a time; others may look but not change it.', 'Rust tracks who owns each value. References (`&`) borrow it; `&mut` borrows it exclusively so data races cannot happen.', { langs: ['rust'], adv: true }),
  g('memory allocation', /\b(malloc|calloc|realloc|free|new\s+\w+|delete\s)\b/, 'Asking the computer to set aside some room, and giving it back later.', 'Manually reserving heap memory and releasing it. Forgetting to release causes leaks; releasing twice causes crashes.', { langs: ['c', 'cpp'], adv: true }),

  // ---------- Go ----------
  g('goroutine', /\bgo\s+(func\b|\w+\()/, 'A helper that works at the same time as you.', 'A lightweight thread managed by the Go runtime, started with the `go` keyword.', { langs: ['go'] }),
  g('channel', /\bchan\b|<-/, 'A pipe between helpers: one drops items in, another picks them up.', 'A typed conduit for passing values between goroutines. Sends and receives block until the other side is ready (unless buffered).', { langs: ['go'] }),
  g('WaitGroup', /sync\.WaitGroup|wg\.(Add|Done|Wait)/, 'A counter that lets you wait until all helpers say "I am done".', 'A `sync.WaitGroup` counts running goroutines; `Wait()` blocks until the counter drops to zero.', { langs: ['go'] }),
  g('defer', /\bdefer\b/, 'A note to self: "do this last, right before leaving".', '`defer` schedules a call to run when the surrounding function returns, which is ideal for cleanup.', { langs: ['go'] }),
  g('short variable declaration (:=)', /:=/, 'Make a new labelled box and fill it in one go.', '`x := v` declares x and infers its type from v; only allowed inside functions.', { langs: ['go'] }),
  g('slice', /\[\]\w+|make\(\[\]/, 'A stretchy list.', 'A dynamically sized view onto an array, created with `[]T{}` or `make`.', { langs: ['go'] }),

  // ---------- SQL ----------
  g('JOIN', /\bjoin\b/i, 'Gluing two lists together by matching something they share, like names on both lists.', 'Combines rows from two tables where a condition (usually matching keys) is true.', { langs: ['sql'] }),
  g('LEFT JOIN', /\bleft\s+(outer\s+)?join\b/i, 'Keep everyone from the first list, even if they have no match in the second.', 'Returns every row from the left table and matching rows from the right; unmatched right columns are NULL.', { langs: ['sql'] }),
  g('INNER JOIN', /\b(inner\s+join|(?<!left\s)(?<!right\s)(?<!full\s)(?<!cross\s)join)\b/i, 'Keep only the rows that have a partner on both sides.', 'Returns only rows that match in both tables.', { langs: ['sql'] }),
  g('alias (AS)', /\bas\s+\w+|\bfrom\s+\w+\s+[a-z]\b|\bjoin\s+\w+\s+[a-z]\b/i, 'A nickname for a table or column.', 'A short temporary name (`customers c`, `SUM(x) AS revenue`) that makes queries shorter and results clearer.', { langs: ['sql'] }),
  g('GROUP BY', /\bgroup\s+by\b/i, 'Putting rows into piles that share a value so you can count each pile.', 'Collapses rows with the same values into one row per group so aggregate functions can summarise each group.', { langs: ['sql'] }),
  g('HAVING', /\bhaving\b/i, 'Filtering the piles after you have counted them.', 'Filters groups after aggregation (WHERE filters rows before it).', { langs: ['sql'] }),
  g('aggregate function', /\b(count|sum|avg|min|max)\s*\(/i, 'Squishing many numbers into one answer, like a total.', 'COUNT, SUM, AVG, MIN and MAX reduce many rows to a single value (per group when used with GROUP BY).', { langs: ['sql'] }),
  g('NULL', /\bnull\b/i, '"Nothing here" or "unknown", which is different from zero.', 'SQL\'s marker for a missing or unknown value. Comparisons with NULL are neither true nor false; use IS NULL.', { langs: ['sql'] }),
  g('CTE (WITH)', /^\s*with\s+\w+\s+as\s*\(/im, 'Giving a small helper question a name so the big question is easier to read.', 'A Common Table Expression: a named temporary result you can reference later in the same statement.', { langs: ['sql'] }),
  g('window function', /\bover\s*\(/i, 'Looking at neighbours in the list while still keeping every row.', 'Calculates something across a set of related rows (rank, running total) without collapsing them like GROUP BY does.', { langs: ['sql'], adv: true }),
  g('subquery', /\(\s*select\b/i, 'A question inside a question.', 'A SELECT nested inside another statement, used as a value, a list or a table.', { langs: ['sql'] }),
  g('index', /\bcreate\s+(unique\s+)?index\b/i, 'The index at the back of a book, so you do not read every page.', 'A data structure that lets the database find rows without scanning the whole table.', { langs: ['sql'], adv: true }),

  // ---------- Bash ----------
  g('shebang', /^#!/m, 'The first line that tells the computer which program should read this file.', 'The `#!` line that names the interpreter used to run the script.', { langs: ['bash'] }),
  g('exit code', /\bexit\s+\d|\$\?/, 'A number a program gives back saying "all fine" (0) or "something broke".', 'The status returned by a command. 0 means success; anything else means failure.', { langs: ['bash'] }),
  g('pipe (|)', /\|(?!\|)/, 'Handing the output of one tool straight to the next, like a conveyor belt.', 'Connects the stdout of one command to the stdin of the next.', { langs: ['bash'] }),
  g('command substitution', /\$\(|`[^`]+`/, 'Run a mini-command and paste its answer right here.', '`$(cmd)` runs cmd and replaces itself with its output.', { langs: ['bash'] }),
  g('variable expansion', /\$\{?\w+\}?/, 'Replacing a name with the thing it stands for.', '`$NAME` is replaced by the variable\'s value. Quote it (`"$NAME"`) to keep spaces intact.', { langs: ['bash'] }),
  g('quoting', /"\$\w+"/, 'Keeping words together so spaces do not split them.', 'Double quotes stop the shell from splitting a value on spaces or expanding wildcards.', { langs: ['bash'], adv: true }),
  g('redirect (>, >>)', /\s>>?\s*[\w\/.$"]|2>&1|&>/, 'Sending output into a file instead of the screen.', '`>` writes stdout to a file (overwriting), `>>` appends, `2>` redirects errors.', { langs: ['bash'] }),

  // ---------- Markup / styles ----------
  g('semantic element', /<(header|nav|main|section|article|aside|footer)\b/i, 'Page parts with names that say what they are for.', 'HTML elements whose names describe their meaning, which helps accessibility and SEO.', { langs: ['html'] }),
  g('flexbox', /display\s*:\s*(inline-)?flex/, 'A way to line things up in a row or column that stretches nicely.', 'A one-dimensional CSS layout mode that distributes space between children.', { langs: ['css', 'html'] }),
  g('CSS grid', /display\s*:\s*grid/, 'A way to place things on a chessboard of rows and columns.', 'A two-dimensional CSS layout mode with rows and columns.', { langs: ['css', 'html'] }),
  g('CSS variable', /(?<![\w-])--[\w-]+\s*:|var\(--/, 'A named colour or size you can reuse everywhere.', 'A custom property declared as `--name` and read with `var(--name)`.', { langs: ['css', 'html'] }),
  g('media query', /@media/, 'Different rules for different screen sizes.', 'A conditional block that applies styles only when the device matches (width, dark mode, print...).', { langs: ['css', 'html'] }),
  g('specificity / !important', /!important/, 'A rule that shouts "me first!" and ignores the others.', '`!important` overrides normal specificity and makes styles hard to override later.', { langs: ['css', 'html'], adv: true }),
  g('pseudo-class', /:(hover|focus|active|nth-child|first-child|focus-visible)/, 'A rule that applies only in a special moment, like when the mouse is over something.', 'A selector suffix such as `:hover` that matches elements in a particular state.', { langs: ['css'] }),
  g('transition', /\btransition\s*:/, 'Making a change glide instead of jump.', 'Animates a property change over a duration with an easing curve.', { langs: ['css'] }),

  // ---------- Regex ----------
  g('capture group', null, 'Round brackets that remember the part they wrap.', 'A `( ... )` that captures the matched text so you can read it afterwards.', { langs: ['regex', 'javascript', 'typescript'] }),
  g('quantifier', /[*+?]|\{\d+(,\d*)?\}/, 'How many times something may repeat.', '`*` zero or more, `+` one or more, `?` optional, `{n,m}` between n and m.', { langs: ['regex'] }),
  g('character class', /\[[^\]\n]{1,200}\]/, 'A menu of allowed characters; pick one.', 'Square brackets match exactly one character from the listed set or range.', { langs: ['regex'] }),
  g('anchor', /(^|[^\\])[\^$]|\\b/, 'Pins the pattern to the start or end.', '`^` matches the start and `$` the end of the input (or line, with the m flag); `\\b` a word boundary.', { langs: ['regex'] }),
  g('lookahead / lookbehind', /\(\?<?[=!]/, 'Peeking at what comes next without eating it.', 'Zero-width assertions that check what follows or precedes without consuming characters.', { langs: ['regex'], adv: true }),
  g('catastrophic backtracking', /\([^()]*[+*][^()]*\)[+*]/, 'A pattern that gets lost in its own maze on certain inputs.', 'Nested quantifiers can make a regex engine try exponentially many paths on non-matching input (ReDoS).', { langs: ['regex'], adv: true }),

  // ---------- Generic ----------
  g('recursion', null, 'A function that asks a smaller copy of itself to help.', 'A function that calls itself with a smaller problem until it reaches a base case.', { adv: true }),
  g('variable', null, 'A labelled box that stores something.', 'A named storage location for a value.', {}),
  g('function', null, 'A recipe you can follow again and again.', 'A named, reusable block of code that can take inputs and return an output.', {}),
  g('loop', null, 'Doing the same thing again and again.', 'A construct that repeats a block while a condition holds or for each item.', {}),
];

/** Picks the glossary entries relevant to this code. `extra` terms are forced in (idioms). */
export function selectGlossary(code, language, level, extra = []) {
  const wanted = { eli5: 4, beginner: 8, intermediate: 5, expert: 4 }[level] ?? 5;
  const seen = new Set();
  const out = [];
  const consider = (entry) => {
    if (seen.has(entry.term)) return;
    seen.add(entry.term);
    out.push({ term: entry.term, definition: level === 'eli5' ? entry.simple : entry.def, adv: entry.adv });
  };

  for (const term of extra) {
    const e = GLOSSARY.find((x) => x.term === term && (!x.langs || x.langs.includes(language)));
    if (e) consider(e);
  }
  for (const e of GLOSSARY) {
    if (!e.test) continue;
    if (e.langs && !e.langs.includes(language)) continue;
    if (e.test.test(code)) consider(e);
  }

  let pool = out;
  if (level === 'expert') pool = [...out.filter((e) => e.adv), ...out.filter((e) => !e.adv)];
  const result = pool.slice(0, wanted).map(({ term, definition }) => ({ term, definition }));
  // always give first-time readers something useful
  if (!result.length && level !== 'expert') {
    const fb = GLOSSARY.filter((e) => ['function', 'variable'].includes(e.term));
    for (const e of fb) result.push({ term: e.term, definition: level === 'eli5' ? e.simple : e.def });
  }
  return result;
}
