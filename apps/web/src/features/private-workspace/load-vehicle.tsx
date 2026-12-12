export function Vehicle({ type }: { type: string }) {
  return (
    <svg className="load-vehicle" viewBox="0 0 320 86" aria-hidden="true">
      <path d="M8 75h304" stroke="currentColor" opacity=".32" />
      <g fill="#263448" stroke="#0e1929" strokeWidth="1.2">
        <path d="M19 51h281v10H19z" />
        <path d="M87 55v16h31V55m9 0v14h55V55" fill="#92a1b5" />
        <path d="M15 62V39l8-19q2-9 10-10h32v46H37l-9 10H15Z" fill="#3877ee" />
        <path d="M17 39l8-17h21v17z" fill="#15233b" />
        <path d="M21 37l6-13h16l-5 4z" fill="#627c9f" stroke="none" />
        <path d="M49 22h10v18H49zm-24 19h21v10H25zm-6 4h-5v9h5zm33 2h5" fill="#2661c7" />
        <path d="M12 56h13v8H12z" fill="#bdcde0" />
        <path d="M13 57h7v3h-7z" fill="#ffe7a7" />
        <path d="M71 8h231v44H71z" fill="var(--trailer)" stroke="#8091ab" />
        <path d="M73 11h227M73 49h227M295 11v38M77 11v38" stroke="#77869c" />
        {Array.from({ length: 22 }, (_, i) => (
          <path key={i} d={'M' + (79 + i * 10) + ' 46v5'} stroke="#79889f" />
        ))}
        {[36, 74, 232, 254, 276].map((x) => (
          <g key={x}>
            <circle cx={x} cy="65" r="10" fill="#172033" />
            <circle cx={x} cy="65" r="6" fill="#b5c3d4" />
            <circle cx={x} cy="65" r="3" fill="#52627a" />
          </g>
        ))}
      </g>
      <text
        x="184"
        y="35"
        fill="currentColor"
        fontWeight="700"
        fontSize="13"
        textAnchor="middle"
        letterSpacing="1"
      >
        {type}
      </text>
    </svg>
  );
}
