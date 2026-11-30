// Shimmering placeholders shown while data loads.
export function CardSkeletons({ n = 8 }: { n?: number }) {
  return (
    <div className="grid" aria-hidden="true">
      {Array.from({ length: n }, (_, i) => (
        <div key={i} className="card skel-card" style={{ "--i": i } as React.CSSProperties}>
          <span className="skel" style={{ width: 60, height: 60, borderRadius: 4 }} />
          <div className="info" style={{ display: "grid", gap: 8, alignContent: "center" }}>
            <span className="skel" style={{ width: "70%", height: 12 }} />
            <span className="skel" style={{ width: "45%", height: 10 }} />
            <span className="skel" style={{ width: "100%", height: 3 }} />
          </div>
        </div>
      ))}
    </div>
  );
}

export function TokenSkeleton() {
  return (
    <div className="tk" aria-busy="true" aria-label="Opening the token">
      <div className="tk-head">
        <div className="tk-id"><span className="skel" style={{ width: 76, height: 76, borderRadius: 16 }} />
          <div style={{ display: "grid", gap: 10 }}><span className="skel" style={{ width: 260, height: 30 }} /><span className="skel" style={{ width: 200, height: 14 }} /></div>
        </div>
        <div className="tk-mcap"><span className="skel" style={{ width: 180, height: 38 }} /></div>
      </div>
      <div className="tk-grid">
        <div className="tk-main"><div className="surface" style={{ height: 420 }}><span className="skel skel-fill" /></div></div>
        <div className="tk-side"><div className="surface" style={{ height: 470 }}><span className="skel skel-fill" /></div></div>
      </div>
    </div>
  );
}
