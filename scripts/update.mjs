// 프로필 통계 카드를 다시 만든다. GitHub Actions 가 매일 실행한다 (.github/workflows/stats.yml).
//   활동 수(월별 · 연도별)      : 매번 새로 계산. 비공개 저장소 활동도 들어감
//   커밋 · PR · 저장소 · 언어    : 비공개 저장소를 읽을 수 있을 때만 새로 계산 (FULL=1).
//                                 아니면 stats/data.json 에 남긴 마지막 값을 쓰고 카드에 기준 날짜를 적는다
// 합친 숫자만 쓰고 저장소 이름은 남기지 않는다. 숫자가 그대로면 파일을 고치지 않는다.
import { execFileSync } from 'node:child_process'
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

const W = 410, H = 250
const T = {
  light: { bg: '#ffffff', line: '#e7e7e7', base: '#c2c2c2', ink: '#191919', soft: '#666666', bar: '#257de0' },
  dark: { bg: '#191919', line: '#303030', base: '#474747', ink: '#efefef', soft: '#9c9c9c', bar: '#338ced' },
}
const fmt = (n) => n.toLocaleString('en-US')
const text = (x, y, s, o = {}) => `<text x="${x}" y="${y}" font-size="${o.size ?? 13}" font-weight="${o.w ?? 400}" fill="${o.fill}" text-anchor="${o.a ?? 'start'}">${s}</text>`
const card = (t, title, body) => `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${title}" font-family="-apple-system, 'Segoe UI', 'Apple SD Gothic Neo', 'Malgun Gothic', 'Noto Sans KR', sans-serif">
<rect x=".5" y=".5" width="${W - 1}" height="${H - 1}" rx="10" fill="${t.bg}" stroke="${t.line}"/>
${title ? text(24, 36, title, { size: 15, w: 600, fill: t.ink }) : ''}
${body}
</svg>
`
// 세로 막대: 위쪽만 둥글게, 값은 막대 위에
const columns = (t, data) => {
  const x0 = 24, x1 = W - 24, y0 = 66, y1 = 206, step = (x1 - x0) / data.length, bw = Math.min(24, step - 8), max = Math.max(...data.map((d) => d[1]), 1)
  return data.map(([k, v], i) => {
    const cx = x0 + step * (i + 0.5), h = v ? Math.max(2, (v / max) * (y1 - y0 - 14)) : 0, r = Math.min(4, h), x = cx - bw / 2, y = y1 - h
    const bar = h ? `<path d="M${x} ${y1}V${y + r}Q${x} ${y} ${x + r} ${y}H${x + bw - r}Q${x + bw} ${y} ${x + bw} ${y + r}V${y1}Z" fill="${t.bar}"/>` : ''
    return bar + text(cx, y - 6, fmt(v), { size: 11, fill: t.ink, a: 'middle' }) + text(cx, 225, k, { size: 11, fill: t.soft, a: 'middle' })
  }).join('\n') + `\n<line x1="${x0}" x2="${x1}" y1="${y1 + 0.5}" y2="${y1 + 0.5}" stroke="${t.base}"/>`
}
const rows = (t, data) => {
  const x0 = 118, x1 = W - 70, max = data[0][1]
  return data.map(([k, v], i) => {
    const y = 56 + i * 22.5, w = Math.max(5, (v / max) * (x1 - x0))
    return text(24, y + 11, k, { fill: t.ink }) + `<path d="M${x0} ${y}H${x0 + w - 4}Q${x0 + w} ${y} ${x0 + w} ${y + 4}V${y + 10}Q${x0 + w} ${y + 14} ${x0 + w - 4} ${y + 14}H${x0}Z" fill="${t.bar}"/>` + text(x0 + w + 8, y + 11.5, fmt(v), { size: 12, fill: t.ink })
  }).join('\n')
}
const asOf = data.asOf === ymd ? `${ymd} 기준, 비공개 저장소 포함` : `커밋 · PR · 저장소는 ${data.asOf} 기준, 비공개 저장소 포함`
const tiles = (t) => [['커밋', commits], ['병합한 PR', data.pr], [`${now.getFullYear()}년 활동`, years.at(-1)[1]], ['참여한 저장소', data.repos]]
  .map(([k, v], i) => { const x = 24 + (i % 2) * 190, y = 78 + Math.floor(i / 2) * 78; return text(x, y, k, { fill: t.soft }) + text(x, y + 34, fmt(v), { size: 30, w: 600, fill: t.ink }) }).join('\n') + text(24, 228, asOf, { size: 11, fill: t.soft })

fs.mkdirSync('stats', { recursive: true })
const out = {}
for (const [m, t] of Object.entries(T)) {
  out[`stats/summary-${m}.svg`] = card(t, 'GitHub 통계', tiles(t))
  out[`stats/months-${m}.svg`] = card(t, '최근 12개월 활동', columns(t, months))
  out[`stats/years-${m}.svg`] = card(t, '연도별 활동', columns(t, years))
  out[`stats/langs-${m}.svg`] = card(t, '언어별 커밋', rows(t, langs))
}
const list = (d) => d.map(([k, v]) => `${k} ${fmt(v)}`).join(', ')
const pic = (f, alt) => `<picture><source media="(prefers-color-scheme: dark)" srcset="stats/${f}-dark.svg"><img src="stats/${f}-light.svg" width="${W}" alt="${alt}"></picture>`
out['README.md'] = [
  pic('summary', `커밋 ${fmt(commits)}, 병합한 PR ${data.pr}, ${now.getFullYear()}년 활동 ${fmt(years.at(-1)[1])}, 참여한 저장소 ${data.repos}`),
  pic('months', `최근 12개월 활동: ${list(months)}`), pic('langs', `언어별 커밋: ${list(langs)}`), pic('years', `연도별 활동: ${list(years)}`),
].join('\n') + '\n'

// 날짜만 바뀐 것은 바뀐 것으로 치지 않는다
out[DATA] = JSON.stringify(data, null, 2) + '\n'
const plain = (t) => t.replace(/\r\n/g, '\n').replace(/(커밋 · PR · 저장소는 )?\d{4}\.\d+\.\d+( 기준)?/, '')
const changed = Object.entries(out).some(([f, t]) => !fs.existsSync(f) || plain(fs.readFileSync(f, 'utf8')) !== plain(t))
if (changed) for (const [f, t] of Object.entries(out)) fs.writeFileSync(f, t)
console.log(changed ? '갱신함' : '바뀐 숫자 없음')
console.log({ commits, pr: data.pr, repos: data.repos, months, years, langs })
