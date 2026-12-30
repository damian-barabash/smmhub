// House rule: no long dashes in anything that goes out. Same steps as public.no_dash() in the database (0005_no_long_dash.sql).
const DASH = /&(?:mdash|ndash|horbar|#8211|#8212|#8213|#x201[345]);/gi
const MONTH = 'stycznia|lutego|marca|kwietnia|maja|czerwca|lipca|sierpnia|września|października|listopada|grudnia'
export const noDash = (t) => String(t ?? '').replace(DASH, '–')
  .replace(new RegExp(`(${MONTH})[ \\u00a0]*[–—―][ \\u00a0]*(\\d)`, 'gi'), '$1 do $2')
  .replace(/(\d)[ \u00a0]*[–—―][ \u00a0]*(\d)/g, '$1-$2')
  .replace(/(^[ \t]*|\n[ \t]*|>)[–—―][ \u00a0]*/g, '$1- ')
  .replace(/([^\s,;:])[ \u00a0]+[–—―][ \u00a0]+/g, '$1, ')
  .replace(/[–—―]/g, '-')

/** Working notes left inside a caption: they would be published word for word. Returns the first one found. */
export const draftMark = (t) => String(t ?? '').match(/^(?:SCENARIUSZ|UWAGA|GRAFIKA|STORIES|HOOK|Hook|Slajd \d+|Tekst posta|Napis końcowy)[^:\n]{0,30}:[^\n]{0,30}|\[[^\]\n]*(?:DO |LICZBA|ZAKRĘT)[^\]\n]*\]/m)?.[0] ?? ''
