// GitHub Pages has no rewrites. A real index.html per section answers 200; 404.html covers addresses with ids.
import { copyFileSync, mkdirSync } from 'node:fs'
copyFileSync('dist/index.html', 'dist/404.html')
for (const r of ['login', 'kalendarz', 'mailingi', 'szablony', 'media', 'wiedza', 'ustawienia']) { mkdirSync(`dist/${r}`, { recursive: true }); copyFileSync('dist/index.html', `dist/${r}/index.html`) }
