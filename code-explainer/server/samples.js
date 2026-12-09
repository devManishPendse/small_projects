// Example snippets shown as "Try an example" buttons. Served at GET /api/samples and used by the tests.
export const SAMPLES = [
  {
    id: 'debounce',
    title: 'Debounce',
    language: 'javascript',
    code: `// Delay a function until the user has stopped calling it
function debounce(fn, wait = 300) {
  let timer;
  return function (...args) {
    clearTimeout(timer);
    timer = setTimeout(() => fn.apply(this, args), wait);
  };
}

const onSearch = debounce((query) => {
  console.log('Searching for', query);
}, 400);

document.querySelector('#search').addEventListener('input', (e) => onSearch(e.target.value));
`,
  },
  {
    id: 'sql-join',
    title: 'SQL join',
    language: 'sql',
    code: `-- Top customers by revenue in 2025
SELECT c.name,
       c.country,
       COUNT(o.id)        AS order_count,
       SUM(o.total)       AS revenue
FROM customers c
JOIN orders o ON o.customer_id = c.id
LEFT JOIN refunds r ON r.order_id = o.id
WHERE o.created_at >= '2025-01-01'
  AND o.status = 'paid'
  AND r.id IS NULL
GROUP BY c.name, c.country
HAVING SUM(o.total) > 1000
ORDER BY revenue DESC
LIMIT 10;
`,
  },
  {
    id: 'python-decorator',
    title: 'Python decorator',
    language: 'python',
    code: `import time

def retry(times=3, delay=1.0):
    """Retry a flaky function a few times before giving up."""
    def decorator(func):
        def wrapper(*args, **kwargs):
            last_error = None
            for attempt in range(1, times + 1):
                try:
                    return func(*args, **kwargs)
                except Exception as exc:
                    last_error = exc
                    print(f"Attempt {attempt} failed: {exc}")
                    time.sleep(delay)
            raise last_error
        return wrapper
    return decorator

@retry(times=5, delay=0.5)
def fetch_report(url):
    ...
`,
  },
  {
    id: 'regex',
    title: 'Regex (email)',
    language: 'javascript',
    code: `// Validate an email address and split it into user and domain
const EMAIL = /^([\\w.+-]+)@((?:[a-z\\d-]+\\.)+[a-z]{2,})$/i;

function parseEmail(input) {
  const match = EMAIL.exec(input.trim());
  if (!match) return null;
  const [, user, domain] = match;
  return { user, domain: domain.toLowerCase() };
}

console.log(parseEmail('Ada.Lovelace+news@Example.co.uk'));
`,
  },
  {
    id: 'react-hook',
    title: 'React hook',
    language: 'javascript',
    code: `import { useState, useEffect } from 'react';

export function useFetch(url) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);

    fetch(url, { signal: controller.signal })
      .then((res) => {
        if (!res.ok) throw new Error('Request failed: ' + res.status);
        return res.json();
      })
      .then(setData)
      .catch((err) => {
        if (err.name !== 'AbortError') setError(err);
      })
      .finally(() => setLoading(false));

    return () => controller.abort();
  }, [url]);

  return { data, loading, error };
}
`,
  },
  {
    id: 'go-workers',
    title: 'Go worker pool',
    language: 'go',
    code: `package main

import (
	"fmt"
	"sync"
)

func worker(id int, jobs <-chan int, results chan<- int, wg *sync.WaitGroup) {
	defer wg.Done()
	for n := range jobs {
		results <- n * n
	}
	fmt.Println("worker", id, "finished")
}

func main() {
	jobs := make(chan int, 10)
	results := make(chan int, 10)
	var wg sync.WaitGroup

	for w := 1; w <= 3; w++ {
		wg.Add(1)
		go worker(w, jobs, results, &wg)
	}

	for i := 1; i <= 9; i++ {
		jobs <- i
	}
	close(jobs)

	wg.Wait()
	close(results)

	for r := range results {
		fmt.Println(r)
	}
}
`,
  },
  {
    id: 'bash-backup',
    title: 'Bash backup script',
    language: 'bash',
    code: `#!/usr/bin/env bash
# Archive a directory and keep only the 7 newest backups

SRC=$1
DEST=/var/backups

if [ -z "$SRC" ]; then
  echo "usage: backup.sh <directory>"
  exit 1
fi

cd $SRC
STAMP=$(date +%Y%m%d-%H%M%S)
tar -czf $DEST/backup-$STAMP.tar.gz .

for old in $(ls -t $DEST/backup-*.tar.gz | tail -n +8); do
  rm -f $old
done

echo "Backup finished: backup-$STAMP.tar.gz"
`,
  },
  {
    id: 'java-compare',
    title: 'Java user lookup',
    language: 'java',
    code: `import java.util.ArrayList;
import java.util.List;

public class UserService {
    private final List<String> admins = new ArrayList<>();

    public boolean isAdmin(String name) {
        for (int i = 0; i <= admins.size(); i++) {
            if (admins.get(i) == name) {
                return true;
            }
        }
        return false;
    }

    public void addAdmin(String name) {
        try {
            admins.add(name.trim());
        } catch (Exception e) {
        }
    }
}
`,
  },
  {
    id: 'css-card',
    title: 'CSS card',
    language: 'css',
    code: `:root {
  --accent: #7c3aed;
}

.card {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 16px;
  border: 1px solid #e5e7eb;
  border-radius: 12px;
  background: #fff;
  transition: transform 150ms ease, box-shadow 150ms ease;
}

.card:hover {
  transform: translateY(-2px);
  box-shadow: 0 8px 24px rgba(124, 58, 237, 0.18);
}

@media (max-width: 600px) {
  .card { padding: 12px !important; }
}
`,
  },
];
