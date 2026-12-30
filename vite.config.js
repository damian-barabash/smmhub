import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import Icons from 'unplugin-icons/vite'
import { HUB, RAYS, SMM } from './src/components/logoPaths.js'

/** The preloader is plain HTML and CSS inside index.html, so it moves before any script arrives. */
const splash = () => ({
  name: 'splash',
  transformIndexHtml: (html) => {
    const from = (d) => { const [x, y] = d.match(/M(\d+) (\d+)/).slice(1).map(Number); return `--x:${Math.round((654 - x) * 0.55)}px;--y:${Math.round((636 - y) * 0.8)}px` }
    const letter = (dir) => (d, i) => `<path class="l" style="--i:${i + (dir > 0 ? 3 : 0)};--d:${dir}" fill-rule="evenodd" d="${d}"/>`
    return html.replace('<!--splash-->', `<div id="splash" role="status" aria-label="Ładowanie"><svg viewBox="138 314 1032 644" aria-hidden="true">${RAYS.map((d, i) => `<path class="r" style="--i:${i};${from(d)}" d="${d}"/>`).join('')}${SMM.map(letter(-1)).join('')}${HUB.map(letter(1)).join('')}</svg></div>`)
  },
})

export default defineConfig({ plugins: [splash(), react(), Icons({ compiler: 'jsx', jsx: 'react' })], build: { target: 'es2022' } })
