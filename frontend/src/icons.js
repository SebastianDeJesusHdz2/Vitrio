const paths = {
  menu:'<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16"/>',
  home:'<path d="M3 10 12 3l9 7v11h-6v-7H9v7H3z"/>',
  calendar:'<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M3 10h18M8 3v4M16 3v4M8 15h2m4 0h2"/>',
  stats:'<path d="M4 3v18h17M9 16v-5m5 5V5m5 11V8"/>',
  game:'<path d="M6 8h12a3 3 0 0 1 3 2.5l1 5a2.5 2.5 0 0 1-4.1 2.4L15.4 16H8.6l-2.5 1.9A2.5 2.5 0 0 1 2 15.5l1-5A3 3 0 0 1 6 8Z"/><path d="M7 11v4m-2-2h4m7-1h.01m3 2h.01"/>',
  anime:'<path d="m12 2 2.4 6.6L21 11l-6.6 2.4L12 20l-2.4-6.6L3 11l6.6-2.4L12 2Zm7 15v5m-2.5-2.5h5"/>',
  movie:'<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M8 4v16M16 4v16M3 9h5m-5 6h5m8-6h5m-5 6h5"/>',
  series:'<rect x="3" y="7" width="18" height="13" rx="2"/><path d="m8 3 4 4 4-4m-6 13 5-2.5-5-2.5v5Z"/>',
  manga:'<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M14 4v16M3 12h11m3-3h1m-1 5h1"/>',
  book:'<path d="M12 6v14M3 4h4a6 6 0 0 1 5 2 6 6 0 0 1 5-2h4v14h-4a6 6 0 0 0-5 2 6 6 0 0 0-5-2H3Z"/>',
  search:'<circle cx="10.5" cy="10.5" r="5.5"/><path d="m15 15 5 5"/>',
  settings:'<path d="M12 3v2m0 14v2M3 12h2m14 0h2M5.6 5.6 7 7m10 10 1.4 1.4m0-12.8L17 7M7 17l-1.4 1.4"/><circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="2.5"/>',
  plus:'<path d="M12 5v14M5 12h14"/>',
  import:'<path d="M12 4v10m-4-4 4 4 4-4M4 15v4a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-4"/>',
  export:'<path d="M12 15V4m-4 4 4-4 4 4M4 15v4a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-4"/>',
  star:'<path d="m12 3 2.8 5.8 6.4.9-4.6 4.5 1.1 6.4-5.7-3-5.7 3 1.1-6.4L2.8 9.7l6.4-.9L12 3Z"/>',
  palette:'<path d="M12 3A9 9 0 1 0 12 21h2a1.5 1.5 0 0 0 1-2.7 1.5 1.5 0 0 1 1-2.6h2A3 3 0 0 0 21 13a9 9 0 0 0-9-10Z"/><path d="M7 10h.01M10 7h.01M14 7h.01M17 11h.01"/>',
  key:'<circle cx="8" cy="8" r="4"/><path d="m11 11 8 8m-3-3 3-3m-1 5 3-3"/>',
  status:'<path d="M4 19h16M7 16V9m5 7V5m5 11v-4"/>',
  tag:'<path d="M3 5v6l9 9 8-8-9-9H5a2 2 0 0 0-2 2Z"/><circle cx="7.5" cy="7.5" r=".8"/>',
  link:'<path d="m10 14 4-4m-7 7-2 2a3 3 0 0 1-4-4l5-5a3 3 0 0 1 4 0m4 4a3 3 0 0 0 4 0l5-5a3 3 0 0 0-4-4l-2 2" transform="translate(1 0) scale(.92 1)"/>',
  refresh:'<path d="M20 7v5h-5M4 17v-5h5m10.2-2A7.5 7.5 0 0 0 6.4 6.7M4.8 14a7.5 7.5 0 0 0 12.8 3.3"/>',
  check:'<path d="m5 12 4 4L19 6"/>'
};
paths.spark=paths.anime;
export const icons=Object.fromEntries(Object.entries(paths).map(([name,path])=>[name,'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+path+'</svg>']));
