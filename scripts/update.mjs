// 프로필 통계 카드를 다시 만든다. GitHub Actions 가 매일 실행한다 (.github/workflows/stats.yml).
//   활동 수(월별 · 연도별)      : 매번 새로 계산. 비공개 저장소 활동도 들어감
//   커밋 · PR · 저장소 · 언어    : 비공개 저장소를 읽을 수 있을 때만 새로 계산 (FULL=1).
//                                 아니면 stats/data.json 에 남긴 마지막 값을 쓰고 카드에 기준 날짜를 적는다
// 합친 숫자만 쓰고 저장소 이름은 남기지 않는다. 숫자가 그대로면 파일을 고치지 않는다.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs'

const gql = (q, v = {}) => JSON.parse(execFileSync('gh', ['api', 'graphql', '-f', 'query=' + q, ...Object.entries(v).flatMap(([k, x]) => ['-f', `${k}=${x}`])], { encoding: 'utf8', maxBuffer: 5e7 })).data
const LOGIN = 'daev681', DATA = 'stats/data.json'
const now = new Date()
const ymd = `${now.getFullYear()}.${now.getMonth() + 1}.${now.getDate()}`

const cal = gql('query($u:String!){user(login:$u){contributionsCollection{contributionYears contributionCalendar{weeks{contributionDays{date contributionCount}}}}}}', { u: LOGIN }).user.contributionsCollection
const years = cal.contributionYears.sort().map((y) => [String(y), gql(`query($u:String!){user(login:$u){contributionsCollection(from:"${y}-01-01T00:00:00Z",to:"${y}-12-31T23:59:59Z"){contributionCalendar{totalContributions}}}}`, { u: LOGIN }).user.contributionsCollection.contributionCalendar.totalContributions])
const days = cal.contributionCalendar.weeks.flatMap((w) => w.contributionDays)

// 저장소마다 기본 브랜치에서 내가 쓴 커밋을 센다
function countAll() {
  const me = gql('{viewer{id login pullRequests(states:MERGED){totalCount}}}').viewer
  if (me.login !== LOGIN) throw new Error('다른 계정의 토큰')
  const repos = []
  for (let c = null, more = true; more;) {
    const r = gql(`query($id:ID!${c ? ',$c:String!' : ''}){viewer{repositories(first:50${c ? ',after:$c' : ''},affiliations:[OWNER,ORGANIZATION_MEMBER,COLLABORATOR],ownerAffiliations:[OWNER,ORGANIZATION_MEMBER,COLLABORATOR],isFork:false){pageInfo{hasNextPage endCursor} nodes{primaryLanguage{name} defaultBranchRef{target{... on Commit{history(author:{id:$id}){totalCount}}}}}}}}`, { id: me.id, ...(c ? { c } : {}) }).viewer.repositories
    repos.push(...r.nodes.map((n) => ({ lang: n.primaryLanguage?.name, n: n.defaultBranchRef?.target?.history.totalCount ?? 0 })))
    c = r.pageInfo.endCursor; more = r.pageInfo.hasNextPage
  }
  const mine = repos.filter((r) => r.n > 0)
  // 저장소의 주 언어로 커밋을 나눈다 (코드 용량으로 세면 외부 라이브러리가 섞임). 마크업 · 스크립트는 뺌
  const SKIP = ['HTML', 'CSS', 'SCSS', 'Shell', 'PowerShell', 'Batchfile', 'Makefile', 'Dockerfile', 'ASP.NET']
  const byLang = {}
  for (const r of mine) if (r.lang && !SKIP.includes(r.lang)) byLang[r.lang] = (byLang[r.lang] ?? 0) + r.n
  return { asOf: ymd, commits: mine.reduce((a, r) => a + r.n, 0), pr: me.pullRequests.totalCount, repos: mine.length, langs: Object.entries(byLang).sort((a, b) => b[1] - a[1]).slice(0, 8) }
}
let data = fs.existsSync(DATA) ? JSON.parse(fs.readFileSync(DATA, 'utf8')) : null
if (process.env.FULL) {
  const fresh = countAll()
  // 권한 문제로 일부 저장소를 못 읽으면 숫자가 확 줄어든다. 그때는 올리지 않고 멈춘다
  if (data && fresh.commits < data.commits * 0.9) { console.error(`커밋 수가 ${data.commits} → ${fresh.commits} 로 줄어 멈춤. 토큰 권한을 확인할 것`); process.exit(1) }
  data = fresh
}
const { commits, langs } = data

const months = Array.from({ length: 12 }, (_, i) => {
  const d = new Date(now.getFullYear(), now.getMonth() - 11 + i, 1), key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
  return [`${d.getMonth() + 1}월`, days.filter((x) => x.date.startsWith(key)).reduce((a, x) => a + x.contributionCount, 0)]
})

// ───────── 그리기 ─────────
// 카드 네 장을 두 줄로 놓는다. 바깥 여백(M)을 그림에 넣어 카드 사이가 벌어지게 한다
const W = 420, H = 262, M = 6
const T = {
  light: { bg: '#ffffff', line: '#dde3ec', track: '#eef2f8', ink: '#16213a', soft: '#66718a', bar: ['#4f8df5', '#2450c8'] },
  dark: { bg: '#131a27', line: '#263145', track: '#1d2636', ink: '#eef2fa', soft: '#94a1bb', bar: ['#7fb0ff', '#3f74e6'] },
}
const NAVY = { ink: '#ffffff', soft: '#a9b8d8', rule: 'rgba(255,255,255,.16)' } // 첫 카드는 두 테마에서 같은 남색
// 언어 색은 GitHub 이 쓰는 색 (노랑은 흰 바탕에서 보이게 조금 어둡게)
const LANG = { JavaScript: '#e8c52e', 'C#': '#2f9e44', Java: '#c07a24', TypeScript: '#3178c6', 'C++': '#f34b7d', Go: '#00add8', Kotlin: '#a97bff', Python: '#4b7fb5', Rust: '#dea584', Vue: '#41b883', C: '#8a8f98' }
const fmt = (n) => n.toLocaleString('en-US')
const f1 = (n) => +n.toFixed(1)
const text = (x, y, s, o = {}) => `<text x="${f1(x)}" y="${f1(y)}" font-size="${o.size ?? 13}" font-weight="${o.w ?? 400}" fill="${o.fill}" text-anchor="${o.a ?? 'start'}"${o.ls ? ` letter-spacing="${o.ls}"` : ''}>${s}</text>`
const card = (t, title, sub, body, navy) => `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${title}" font-family="-apple-system, 'Segoe UI', 'Apple SD Gothic Neo', 'Malgun Gothic', 'Noto Sans KR', sans-serif">
<defs>
<linearGradient id="bar" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${t.bar[0]}"/><stop offset="1" stop-color="${t.bar[1]}"/></linearGradient>
<linearGradient id="navy" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#0f1b38"/><stop offset="1" stop-color="#23469c"/></linearGradient>
<linearGradient id="area" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#8fb6ff" stop-opacity=".42"/><stop offset="1" stop-color="#8fb6ff" stop-opacity="0"/></linearGradient>
<clipPath id="clip"><rect x="${M}" y="${M}" width="${W - 2 * M}" height="${H - 2 * M}" rx="14"/></clipPath>
</defs>
<style>
/* 처음 열 때 막대가 한 번 자란다. 움직임을 줄이도록 설정한 사람에게는 바로 보인다 */
@keyframes up { from { transform: scaleY(0) } }
@keyframes wide { from { transform: scaleX(0) } }
.up { transform-box: fill-box; transform-origin: bottom; animation: up .7s cubic-bezier(.2,.8,.2,1) backwards }
.wide { transform-box: fill-box; transform-origin: left; animation: wide .8s cubic-bezier(.2,.8,.2,1) backwards }
@media (prefers-reduced-motion: reduce) { .up, .wide { animation: none } }
</style>
<rect x="${M + 0.5}" y="${M + 0.5}" width="${W - 2 * M - 1}" height="${H - 2 * M - 1}" rx="14" fill="${navy ? 'url(#navy)' : t.bg}"${navy ? '' : ` stroke="${t.line}"`}/>
${title && !navy ? text(28, 42, title, { size: 16, w: 700, fill: t.ink }) + text(W - 28, 42, sub, { size: 12, fill: t.soft, a: 'end' }) : ''}
${body}
</svg>
`
// 세로 막대: 옅은 바탕 막대 위에 값을 채운다. 작은 값은 숫자를 생략 (README 의 대체 글에는 전부 있음)
const columns = (t, data, bw, all) => {
  const x0 = 28, x1 = W - 28, y0 = 78, y1 = 212, step = (x1 - x0) / data.length, max = Math.max(...data.map((d) => d[1]), 1)
  return data.map(([k, v], i) => {
    const cx = x0 + step * (i + 0.5), h = v ? Math.max(4, (v / max) * (y1 - y0)) : 0, x = f1(cx - bw / 2), big = all || v > max * 0.05
    return `<rect x="${x}" y="${y0}" width="${bw}" height="${y1 - y0}" rx="5" fill="${t.track}"/>`
      + (h ? `<rect class="up" style="animation-delay:${i * 40}ms" x="${x}" y="${f1(y1 - h)}" width="${bw}" height="${f1(h)}" rx="${Math.min(5, f1(h / 2))}" fill="url(#bar)"/>` : '')
      + (big ? text(cx, v === max ? y0 - 8 : y1 - h - 7, fmt(v), { size: 11.5, w: 600, fill: t.ink, a: 'middle' }) : '')
      + text(cx, 232, k, { size: 11.5, fill: t.soft, a: 'middle' })
  }).join('\n')
}
// 언어: 전체를 한 줄로 나눈 막대 + 이름과 커밋 수
const languages = (t) => {
  const x0 = 28, x1 = W - 28, gap = 2, sum = langs.reduce((a, l) => a + l[1], 0), free = x1 - x0 - gap * (langs.length - 1)
  let x = x0
  const bar = langs.map(([k, v]) => { const w = (v / sum) * free, r = `<rect x="${f1(x)}" y="64" width="${f1(w)}" height="16" fill="${LANG[k] ?? '#8a8f98'}"/>`; x += w + gap; return r }).join('')
  const half = Math.ceil(langs.length / 2)
  const list = langs.map(([k, v], i) => {
    const lx = i < half ? 28 : 222, y = 120 + (i % half) * 36
    return `<circle cx="${lx + 5}" cy="${y - 4.5}" r="5" fill="${LANG[k] ?? '#8a8f98'}"/>` + text(lx + 18, y, k, { size: 14, fill: t.ink }) + text(lx + 170, y, fmt(v), { size: 14, w: 600, fill: t.ink, a: 'end' })
  }).join('\n')
  return `<clipPath id="pill"><rect x="${x0}" y="64" width="${x1 - x0}" height="16" rx="8"/></clipPath><g clip-path="url(#pill)"><g class="wide">${bar}</g></g>\n${list}`
}
// 첫 카드: 뒤에 깔린 선은 최근 1년의 주별 활동 (장식이 아니라 실제 값)
const weeks = cal.contributionCalendar.weeks.map((w) => w.contributionDays.reduce((a, d) => a + d.contributionCount, 0))
const asOf = data.asOf === ymd ? `${ymd} 기준, 비공개 저장소 포함` : `커밋 · PR · 저장소는 ${data.asOf} 기준, 비공개 저장소 포함`
const summary = () => {
  const top = Math.max(...weeks, 1), pts = weeks.map((v, i) => `${f1(M + (i / (weeks.length - 1)) * (W - 2 * M))} ${f1(152 - (v / top) * 104)}`)
  const small = [['병합한 PR', data.pr], [`${now.getFullYear()}년 활동`, years.at(-1)[1]], ['참여한 저장소', data.repos]]
  return `<g clip-path="url(#clip)"><path d="M${pts.join('L')}L${W - M} 152L${M} 152Z" fill="url(#area)"/><path d="M${pts.join('L')}" fill="none" stroke="#a9c6ff" stroke-opacity=".75" stroke-width="1.5" stroke-linejoin="round"/></g>`
    + text(28, 46, '커밋', { size: 14, fill: NAVY.soft }) + text(27, 98, fmt(commits), { size: 50, w: 700, fill: NAVY.ink, ls: '-1.5' })
    + `<line x1="28" x2="${W - 28}" y1="162.5" y2="162.5" stroke="${NAVY.rule}"/>`
    + small.map(([k, v], i) => text(28 + i * 130, 186, k, { size: 12, fill: NAVY.soft }) + text(28 + i * 130, 212, fmt(v), { size: 22, w: 700, fill: NAVY.ink })).join('\n')
    + text(28, 240, asOf, { size: 11, fill: NAVY.soft })
}

fs.mkdirSync('stats', { recursive: true })
const out = {}
for (const [m, t] of Object.entries(T)) {
  out[`stats/summary-${m}.svg`] = card(t, 'GitHub 통계', '', summary(), true)
  out[`stats/months-${m}.svg`] = card(t, '월별 활동', '최근 12개월', columns(t, months, 18))
  out[`stats/langs-${m}.svg`] = card(t, '언어별 커밋', '저장소의 주 언어 기준', languages(t))
  out[`stats/years-${m}.svg`] = card(t, '연도별 활동', `${years[0][0]} ~ ${years.at(-1)[0]}`, columns(t, years, 24, true))
}
const list = (d) => d.map(([k, v]) => `${k} ${fmt(v)}`).join(', ')
// 주소 뒤에 내용에서 뽑은 값을 붙인다. 그림이 바뀌면 주소도 바뀌어 예전 그림이 캐시로 남지 않는다
const url = (f) => `${f}?v=${createHash('sha1').update(out[f]).digest('hex').slice(0, 8)}`
const pic = (f, alt) => `<picture><source media="(prefers-color-scheme: dark)" srcset="${url(`stats/${f}-dark.svg`)}"><img src="${url(`stats/${f}-light.svg`)}" width="${W}" alt="${alt}"></picture>`
out['README.md'] = [
  pic('summary', `커밋 ${fmt(commits)}, 병합한 PR ${data.pr}, ${now.getFullYear()}년 활동 ${fmt(years.at(-1)[1])}, 참여한 저장소 ${data.repos}`),
  pic('months', `최근 12개월 활동: ${list(months)}`), pic('langs', `언어별 커밋: ${list(langs)}`), pic('years', `연도별 활동: ${list(years)}`),
].join('') + '\n'

// 날짜만 바뀐 것은 바뀐 것으로 치지 않는다
out[DATA] = JSON.stringify(data, null, 2) + '\n'
const plain = (t) => t.replace(/\r\n/g, '\n').replace(/(커밋 · PR · 저장소는 )?\d{4}\.\d+\.\d+( 기준)?/, '').replace(/\?v=\w+/g, '')
const changed = Object.entries(out).some(([f, t]) => !fs.existsSync(f) || plain(fs.readFileSync(f, 'utf8')) !== plain(t))
if (changed) for (const [f, t] of Object.entries(out)) fs.writeFileSync(f, t)
console.log(changed ? '갱신함' : '바뀐 숫자 없음')
console.log({ commits, pr: data.pr, repos: data.repos, months, years, langs })
