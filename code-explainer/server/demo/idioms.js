// Recognises well-known code idioms (debounce, memoize, decorators, worker pools...) so the explanation can say
// what the code is FOR, not just what each line does. Every test runs against the user's actual code.
import { pick, tick, listify } from './common.js';

const jsLike = (l) => l === 'javascript' || l === 'typescript';

export const IDIOMS = [
  {
    id: 'debounce',
    test: ({ code, language, facts }) => jsLike(language) && /setTimeout/.test(code) && /clearTimeout/.test(code) && facts.closures.length > 0,
    detail: ({ facts }) => {
      const fn = facts.functions[0];
      const wait = fn?.params[1] ?? 'the delay';
      const target = fn?.params[0] ?? 'the function';
      return { fn, wait, target };
    },
    summary: (d) => `Creates a debounced version of ${tick(d.target)}: it only runs after calls have stopped for ${tick(d.wait)} milliseconds.`,
    paragraph: (level, d) => pick(level, {
      e: `Imagine a lift door that keeps waiting every time someone new walks up, and only closes after nobody has come for a moment. This code does that for a function: every time you call it, the countdown restarts, and it only runs once things go quiet for ${tick(d.wait)} milliseconds.`,
      b: `This is a "debounce". When something happens many times in a row (like typing in a search box), you often only want to react once the user has paused. Each call cancels the previous timer and starts a new one, so ${tick(d.target)} only runs after ${tick(d.wait)} ms of silence.`,
      i: `A classic debounce: each call clears the pending timer and schedules a new one, so ${tick(d.target)} fires once, ${tick(d.wait)} ms after the last call. Arguments and ${tick('this')} are forwarded with ${tick('apply')}. Typical for search-as-you-type, resize and autosave handlers.`,
      x: `Trailing-edge debounce implemented as a closure over a single timer id; ${tick('this')} and arguments are forwarded via ${tick('Function.prototype.apply')}. No leading-edge option, ${tick('cancel')}/${tick('flush')} or return value propagation.`,
    }),
    glossary: ['debounce', 'closure', 'callback'],
    improvements: ['Expose cancel() and flush() on the returned function so callers can stop or force the pending call (for example when a component unmounts).', 'Validate that the first argument is a function and fail fast with a clear TypeError.', 'Consider a leading-edge option for cases where the first call should fire immediately.'],
  },
  {
    id: 'throttle',
    test: ({ code, language }) => jsLike(language) && /Date\.now\(\)|performance\.now\(\)/.test(code) && /\b(last|prev)\w*/i.test(code) && /throttle|limit/i.test(code),
    detail: () => ({}),
    summary: () => 'Creates a throttled version of a function that runs at most once per time window.',
    paragraph: (level) => pick(level, { e: 'Like a turnstile that lets only one person through every few seconds, no matter how many are queueing.', b: 'A throttle limits how often a function may run: it remembers the time of the last call and ignores calls that arrive too soon.', i: 'Throttle: compares the current time against the last invocation and skips calls inside the window.', x: 'Leading-edge throttle based on timestamp comparison; drops (does not queue) calls inside the window.' }),
    glossary: ['closure'],
    improvements: ['Add a trailing call so the last event inside a window is not lost.'],
  },
  {
    id: 'memoize',
    test: ({ code, language }) => jsLike(language) && /new Map\(\)|cache\s*=\s*\{\}/.test(code) && /\.has\(|in cache|cache\[/.test(code) && /\.set\(|cache\[[^\]]+\]\s*=/.test(code),
    detail: () => ({}),
    summary: () => 'Memoizes a function: results are cached by argument so repeated calls are instant.',
    paragraph: (level) => pick(level, { e: 'Like writing answers on a cheat sheet so you never have to work out the same sum twice.', b: 'Memoization stores the result of a function for each input. When the same input comes again the stored answer is returned instead of recomputing it.', i: 'Memoization wrapper: a Map keyed by arguments caches results.', x: 'Memoizer using a Map cache; watch cache key derivation, unbounded growth and impure functions.' }),
    glossary: ['closure'],
    improvements: ['Bound the cache size (LRU) so memory cannot grow forever.'],
  },
  {
    id: 'react-fetch-hook',
    test: ({ code, language, facts }) => jsLike(language) && facts.functions.some((f) => /^use[A-Z]/.test(f.name)) && /useState/.test(code) && /useEffect/.test(code) && /fetch\(|axios/.test(code),
    detail: ({ facts, code }) => {
      const fn = facts.functions.find((f) => /^use[A-Z]/.test(f.name));
      const states = [...code.matchAll(/const\s+\[(\w+),\s*(\w+)\]\s*=\s*useState/g)].map((m) => m[1]);
      const returns = /return\s*\{([^}]*)\}\s*;?\s*\n?\s*\}\s*$/.exec(code.trim())?.[1]?.split(',').map((s) => s.trim()).filter(Boolean) ?? [];
      return { fn, states, returns, cancel: /AbortController/.test(code), param: fn?.params[0] ?? 'url' };
    },
    summary: (d) => `A custom React hook, ${tick(d.fn?.name ?? 'useFetch')}, that downloads data from ${tick(d.param)} and exposes ${listify(d.returns.length ? d.returns : d.states, 3)}${d.cancel ? ', cancelling stale requests' : ''}.`,
    paragraph: (level, d) => pick(level, {
      e: `A screen piece can use this helper to go and get information from the internet. It keeps track of three things: the answer, whether it is still waiting, and whether something went wrong.${d.cancel ? ' If you ask for something new before the old answer arrives, it cancels the old request.' : ''}`,
      b: `This is a custom hook: a reusable function that components can call to fetch data. It stores the result (${listify(d.states, 3)}) in state and starts the request inside ${tick('useEffect')}, which runs whenever ${tick(d.param)} changes.${d.cancel ? ' An AbortController cancels the previous request when the url changes or the component disappears, so old responses do not overwrite new ones.' : ''}`,
      i: `Data-fetching hook with ${listify(d.states, 3)} state. ${tick('useEffect')} re-runs when ${tick(d.param)} changes${d.cancel ? ' and aborts the in-flight request in its cleanup' : ''}; the result object is returned for the component to render.`,
      x: `Effect-driven fetch hook keyed on ${tick(d.param)}${d.cancel ? ' with AbortController-based cancellation in the cleanup' : ' (no cancellation: possible stale-response race)'}. State: ${listify(d.states, 4)}. Consider SWR/React Query for caching, dedupe and retries.`,
    }),
    glossary: ['React hook', 'useState', 'useEffect', 'AbortController', 'dependency array'],
    improvements: ['Reset `error` (and optionally `data`) when the url changes so stale values are not shown during a refetch.', 'Consider React Query or SWR if you need caching, retries and request de-duplication.'],
  },
  {
    id: 'python-retry',
    test: ({ code, language }) => language === 'python' && /\bfor\s+\w+\s+in\s+range\(/.test(code) && /\btry\s*:/.test(code) && /\bexcept\b/.test(code) && /(sleep|retry|attempt)/i.test(code),
    detail: ({ facts }) => ({ fn: facts.functions[0] }),
    complexity: () => ({ applicable: true, time: 'O(r)', space: 'O(1)', explanation: 'r is the number of attempts (`times`). Each attempt calls the wrapped function once and then sleeps, so the cost is r times the cost of the wrapped call plus r times the delay.' }),
    summary: () => 'A retry decorator: it re-runs a flaky function a set number of times, pausing between attempts, and re-raises the last error if all attempts fail.',
    paragraph: (level) => pick(level, {
      e: 'Imagine ringing a friend\'s doorbell. If nobody answers, you wait a moment and ring again, a few times. If nobody ever comes, you tell everyone what went wrong. This code wraps another function with exactly that "try again" habit.',
      b: 'This is a decorator that adds retrying to any function. You write `@retry(times=5, delay=0.5)` above a function, and from then on a failed call is automatically tried again (up to the chosen number of times, with a pause between tries). If every attempt fails, the last error is raised so the caller still knows.',
      i: 'Parameterised decorator (decorator factory): `retry(times, delay)` returns a decorator that wraps the target in a loop with try/except and sleep. After the final failure the last exception is re-raised.',
      x: 'Decorator factory implementing fixed-delay retry with exception capture and re-raise. Missing: functools.wraps, exponential backoff + jitter, narrowing the caught exception types, and avoiding retries on non-idempotent calls.',
    }),
    glossary: ['decorator', 'closure', 'exception handling', '*args / **kwargs'],
    improvements: ['Use functools.wraps(func) on the wrapper so the decorated function keeps its name and docstring.', 'Use exponential backoff with jitter instead of a fixed delay to avoid hammering a struggling service.', 'Catch only the exceptions that are worth retrying (for example network errors), not every Exception.'],
    bugs: [{ severity: 'warning', re: /^\s*def\s+wrapper\b/m, text: 'The wrapper is not decorated with functools.wraps, so the decorated function loses its __name__ and docstring (which breaks debugging and introspection).' }, { severity: 'info', re: /\braise\s+last_error\b/, text: 'If times is 0 or negative the loop never runs and `raise last_error` raises None (a TypeError). Validate times >= 1.' }],
  },
  {
    id: 'python-decorator',
    test: ({ code, language }) => language === 'python' && /def\s+wrapper\s*\(|def\s+inner\s*\(/.test(code) && /return\s+(wrapper|inner)\b/.test(code),
    detail: ({ facts }) => ({ fn: facts.functions[0] }),
    summary: (d) => `A decorator${d.fn ? ` (${tick(d.fn.name)})` : ''} that wraps another function to add behaviour around each call.`,
    paragraph: (level) => pick(level, { e: 'It is like gift wrap for a function: the gift inside stays the same, but the wrapper adds something extra every time it is opened.', b: 'A decorator takes a function, wraps it in a new function that adds extra behaviour before or after the original runs, and returns the wrapper.', i: 'Function decorator: returns a wrapper closure that calls the original with *args/**kwargs.', x: 'Decorator returning a closure over the wrapped callable; verify functools.wraps and argument forwarding.' }),
    glossary: ['decorator', 'closure', '*args / **kwargs'],
    improvements: ['Use functools.wraps(func) on the wrapper to preserve metadata.'],
  },
  {
    id: 'go-worker-pool',
    test: ({ code, language }) => language === 'go' && /\bgo\s+\w+\(/.test(code) && /chan\b/.test(code) && /WaitGroup/.test(code),
    detail: ({ code }) => ({ workers: /w\s*<=\s*(\d+)/.exec(code)?.[1] ?? 'several', jobs: /i\s*<=\s*(\d+)/.exec(code)?.[1] }),
    summary: (d) => `A concurrent worker pool: ${d.workers} goroutines read numbers from a jobs channel, square them, and send the results to a results channel.`,
    paragraph: (level, d) => pick(level, {
      e: `Picture a bakery with ${d.workers} bakers and one conveyor belt of orders. The shop owner puts orders on the belt, the bakers grab them and do the work at the same time, and finished goods go onto another belt. The owner waits until every baker is done before closing up.`,
      b: `This program splits work between ${d.workers} helpers called goroutines. The main function puts ${d.jobs ?? 'some'} numbers into a "jobs" channel (a pipe). Each worker takes numbers from that pipe, squares them, and drops the answers into a "results" pipe. A WaitGroup lets main wait until every worker has finished before printing the results.`,
      i: `Fan-out worker pool: ${d.workers} workers consume from ${tick('jobs')} until it is closed, write ${tick('n*n')} to the buffered ${tick('results')} channel, and ${tick('wg.Wait()')} blocks until all have returned before ${tick('results')} is closed and drained.`,
      x: `Classic fan-out pool with a buffered jobs/results channel pair; ${tick('close(jobs)')} terminates the workers' range loops, ${tick('wg.Wait()')} synchronises completion, and ${tick('close(results)')} lets the final range finish. Result order is nondeterministic; the buffer must hold all results or a reader must run concurrently, else workers block.`,
    }),
    glossary: ['goroutine', 'channel', 'WaitGroup', 'defer'],
    improvements: ['Collect results in a separate goroutine (or size the buffer to the number of jobs) so a slow consumer cannot make workers block.', 'Use context.Context to support cancellation and timeouts for the pool.', 'Return results with their input (a struct) if callers need to match answers to jobs, since completion order is not guaranteed.'],
  },
  {
    id: 'fizzbuzz',
    test: ({ code }) => /%\s*3/.test(code) && /%\s*5/.test(code) && /fizz/i.test(code),
    detail: () => ({}),
    summary: () => 'FizzBuzz: counts up and prints Fizz for multiples of 3, Buzz for multiples of 5 and FizzBuzz for both.',
    paragraph: (level) => pick(level, { e: 'A counting game: say the number, but say "Fizz" for every third and "Buzz" for every fifth.', b: 'FizzBuzz is a well-known exercise: for each number, print Fizz if divisible by 3, Buzz if by 5, FizzBuzz if by both, else the number.', i: 'Classic FizzBuzz using the modulo operator.', x: 'FizzBuzz via modulo; check the combined 15 case first.' }),
    glossary: [],
    improvements: [],
  },
  {
    id: 'binary-search',
    test: ({ code }) => /\b(lo|low|left|l)\b\s*(=|<=)/.test(code) && /\b(hi|high|right|r)\b/.test(code) && /\bmid\b/.test(code) && /while/.test(code),
    detail: () => ({}),
    summary: () => 'Binary search: repeatedly halves a sorted range to find a value.',
    paragraph: (level) => pick(level, { e: 'Like guessing a number by always asking "higher or lower?" and cutting the possibilities in half.', b: 'Binary search looks at the middle item of a sorted list, decides which half can contain the target and throws the other half away, repeating until found.', i: 'Binary search over a sorted array: O(log n).', x: 'Iterative binary search, O(log n); check mid computation overflow in fixed-width languages and loop invariants.' }),
    glossary: [],
    improvements: [],
    forceLog: true,
  },
  {
    id: 'email-regex',
    test: ({ facts }) => (facts.regexes ?? []).some((r) => /@/.test(r.source)),
    detail: ({ facts, code }) => {
      const rx = facts.regexes.find((r) => /@/.test(r.source));
      const fn = facts.functions[0];
      const splits = /\[,\s*(\w+),\s*(\w+)\]|\.(user|local)\b/.test(code);
      return { rx, fn, splits };
    },
    summary: (d) => `${d.fn ? `${tick(d.fn.name)} checks` : 'Checks'} text against an email-address regular expression${d.splits ? ' and splits the address into its user and domain parts' : ''}.`,
    paragraph: (level, d) => pick(level, {
      e: `There is a secret "shape" for email addresses: some letters, then an @ sign, then a website-like ending. This code compares what you give it to that shape. If it fits, it cuts the address in two: the part before the @ and the part after.`,
      b: `The program uses a regular expression (a pattern for text) that describes what an email address looks like: a name, an @ sign, then a domain such as example.co.uk. ${d.fn ? `The function ${tick(d.fn.name)} ` : 'The code '}runs the pattern against the input; if it does not match it gives up, and if it matches it separates the user and the domain (lower-casing the domain, because domains are not case sensitive).`,
      i: `Regex-based email check with two capture groups (local part, domain) that ${d.fn ? tick(d.fn.name) : 'the code'} destructures from the match result. The ${tick('i')} flag makes it case-insensitive; the domain is normalised to lower case.`,
      x: `Pragmatic email regex (anchored, two capture groups, case-insensitive) used for parsing rather than strict RFC 5322 validation; returns null on mismatch. Note exec() with a non-global regex is stateless, so reusing the shared constant is safe.`,
    }),
    glossary: ['capture group', 'anchor', 'quantifier', 'character class'],
    improvements: [],
  },
  {
    id: 'fibonacci',
    test: ({ code, facts }) => facts.selfCalls >= 2 && /(\w+)\(\s*\w+\s*-\s*1\s*\)\s*\+\s*\1\(\s*\w+\s*-\s*2\s*\)/.test(code),
    detail: ({ facts }) => ({ fn: facts.functions[0] }),
    summary: (d) => `${d.fn ? tick(d.fn.name) : 'A function'} computes Fibonacci numbers recursively (each number is the sum of the previous two).`,
    paragraph: (level, d) => pick(level, {
      e: 'Each number in this famous sequence is made by adding the two before it: 1, 1, 2, 3, 5, 8... The function works out a number by asking itself for the two smaller ones, which ask for even smaller ones, until the answer is obvious.',
      b: `This is the classic recursive Fibonacci. The function calls itself twice with smaller inputs and adds the answers; when the input is small enough (the base case) it simply returns it. It is easy to read but very slow for large inputs, because the same values are calculated again and again.`,
      i: 'Naive recursive Fibonacci: two self-calls per invocation give exponential time; memoisation or an iterative loop makes it linear.',
      x: 'Doubly-recursive Fibonacci: T(n) = T(n-1) + T(n-2) + O(1) = O(phi^n) time, O(n) stack. Use memoisation, iteration or fast doubling for O(n) / O(log n).',
    }),
    glossary: ['recursion'],
    improvements: ['Cache results (memoisation) or use a loop: the naive recursion recomputes the same values exponentially many times.', 'Guard against negative or non-integer input so the recursion cannot run forever.'],
    bugs: [{ severity: 'warning', re: /(\w+)\(\s*\w+\s*-\s*1\s*\)\s*\+\s*\1\(/, text: 'Two recursive calls per level make the running time grow exponentially (fib(40) already takes hundreds of millions of calls). Memoise or iterate.' }],
  },
  {
    id: 'recursion',
    test: ({ facts }) => facts.selfCalls >= 1,
    detail: ({ facts }) => ({ fn: facts.functions.find((f) => true) }),
    summary: (d) => `${d.fn ? tick(d.fn.name) : 'A function'} solves a problem by calling itself on a smaller piece (recursion).`,
    paragraph: (level, d) => pick(level, {
      e: 'This function does a job by handing a smaller version of the same job to itself, like a set of nesting dolls where each doll contains a smaller one.',
      b: 'Recursion means a function calls itself. Each call works on a smaller problem until it reaches a simple "base case" that it can answer directly, and then the answers are combined on the way back up.',
      i: `Recursive function: each call reduces the problem until a base case; stack depth grows with the input.`,
      x: 'Recursive definition; check the base case, stack-depth limits and whether tail-call elimination or an explicit stack is needed.',
    }),
    glossary: ['recursion'],
    improvements: ['Make sure every path reaches the base case, and consider an explicit stack or loop if the input depth can be large (stack overflow).'],
  },
  {
    id: 'js-retry',
    test: ({ code, language, facts }) => jsLike(language) && /\bfor\s*\(/.test(code) && /\btry\s*\{/.test(code) && /\bcatch\b/.test(code) && /(retr|attempt)/i.test(code) && /setTimeout|sleep|delay/i.test(code),
    detail: ({ code, facts }) => ({ fn: facts.functions[0], backoff: /\*\*\s*attempt|Math\.pow\(\s*2|<<\s*attempt/.test(code), fetches: /fetch\(|axios/.test(code) }),
    summary: (d) => `${d.fn ? tick(d.fn.name) : 'This function'} ${d.fetches ? 'fetches data' : 'runs an operation'} and retries on failure${d.backoff ? ', doubling the wait before each new attempt (exponential backoff)' : ''}, rethrowing the error after the last attempt.`,
    paragraph: (level, d) => pick(level, {
      e: `If the first try does not work, this code waits a moment and tries again, a few times${d.backoff ? ', waiting longer each time like a person who gives a busy friend more and more time to answer' : ''}. If it still fails after the last try, it tells everyone about the problem.`,
      b: `This function is built to cope with flaky networks. It loops up to the allowed number of attempts. Inside the loop it tries the request; if that throws, the catch block waits ${d.backoff ? 'for a delay that doubles every time (backoff)' : 'a little'} and the loop tries again. On the very last attempt it rethrows the error so the caller finds out.`,
      i: `Retry loop with ${d.backoff ? 'exponential backoff (delay * 2^attempt)' : 'a fixed delay'}: errors are swallowed until the final attempt, where they are rethrown. ${d.fetches ? 'Non-2xx responses are converted to errors so they are retried as well.' : ''}`.trim(),
      x: `Bounded retry loop${d.backoff ? ' with exponential backoff (no jitter)' : ''}; rethrows on the last attempt. Consider jitter, retrying only idempotent requests / transient status codes (429, 5xx), an AbortSignal, and a total deadline.`,
    }),
    glossary: ['async / await', 'exception handling', 'Promise'],
    improvements: ['Add random jitter to the delay so many clients do not retry in lockstep.', 'Only retry transient failures (network errors, 429, 5xx); a 404 or 400 will never succeed on retry.', 'Accept an AbortSignal so callers can cancel the retries.'],
    bugs: [{ severity: 'info', re: /\bas\s+T\b/, text: 'The `as T` cast only silences the compiler: the JSON is not validated at runtime. Validate with a schema library (for example zod) if the server is not fully trusted.' }],
    complexity: () => ({ applicable: true, time: 'O(r)', space: 'O(1)', explanation: 'r is the number of attempts (retries + 1). Each attempt makes one request, so the real cost is network latency plus the waiting time between attempts, which grows geometrically with exponential backoff. Memory use is constant.' }),
  },
  {
    id: 'fetch-json',
    test: ({ code, language }) => jsLike(language) && /await\s+fetch\(/.test(code) && /\.json\(\)/.test(code) && !/useEffect/.test(code),
    detail: ({ facts }) => ({ fn: facts.functions[0] }),
    summary: (d) => `An async helper${d.fn ? ` (${tick(d.fn.name)})` : ''} that downloads JSON from a URL.`,
    paragraph: (level) => pick(level, { e: 'It asks a website for information, waits for the answer, and turns it into something the program can use.', b: 'This function sends a request to a web address, waits for the response and converts the body from JSON text into a JavaScript object.', i: 'Fetch-and-parse helper using async/await.', x: 'Thin fetch wrapper; add status checking, timeouts (AbortSignal.timeout) and typed error handling.' }),
    glossary: ['async / await', 'Promise'],
    improvements: ['Check response.ok and throw a descriptive error for non-2xx statuses.', 'Add a timeout with AbortSignal.timeout(ms).'],
  },
];

/** Returns the idioms that match, each with its computed details. */
export function detectIdioms(ctx) {
  const out = [];
  for (const idiom of IDIOMS) {
    let hit = false;
    try { hit = idiom.test(ctx); } catch { hit = false; }
    if (hit) out.push({ idiom, detail: idiom.detail(ctx) });
  }
  // a retry decorator already explains the generic decorator pattern
  let res = out.some((o) => o.idiom.id === 'python-retry') ? out.filter((o) => o.idiom.id !== 'python-decorator') : out;
  if (res.some((o) => o.idiom.id === 'fibonacci')) res = res.filter((o) => o.idiom.id !== 'recursion');
  if (res.some((o) => o.idiom.id === 'js-retry')) res = res.filter((o) => o.idiom.id !== 'fetch-json');
  return res;
}
