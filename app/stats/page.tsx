
async function getCSV(){
  const r = await fetch(`${process.env.NEXT_PUBLIC_BASE_URL || ''}/api/leaderboard.csv`, { cache: 'no-store' })
  const text = await r.text()
  return text
}

export default async function StatsPage(){
  const csv = await getCSV()
  return (
    <div className="container">
      <h1>Global Leaderboard (CSV)</h1>
      <a className="pill" href="/api/leaderboard.csv">Download CSV</a>
      <pre style={{whiteSpace:'pre-wrap'}}>{csv}</pre>
    </div>
  )
}
