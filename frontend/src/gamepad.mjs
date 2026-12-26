// Read the standard controller layout only while the player is browsing the game grid.
export function watchController(enabled, changePage) {
  let last = '';
  let next = 0;
  const timer = setInterval(()=>{
    if (!enabled() || !document.hasFocus() || !navigator.getGamepads) return;
    const pad = Array.from(navigator.getGamepads()).find(device=>device?.mapping==='standard');
    if (!pad) return;
    const pressed = [0,1,4,5,12,13,14,15].find(id=>pad.buttons[id]?.pressed);
    const [x,y] = pad.axes;
    const action = pressed ?? (x<-.65?14:x>.65?15:y<-.65?12:y>.65?13:'');
    if (action==='') {last='';return;}
    if (action===last && (action<12 || performance.now()<next)) return;
    next=performance.now()+(last===action?170:360);
    last=action;
    const cards = [...document.querySelectorAll('.grid .card-body')];
    if (!cards.length) return;
    const active=cards.indexOf(document.activeElement);
    if (action===4 || action===5) return changePage(action===4?-1:1);
    if (action===0 && active>=0) return cards[active].click();
    if (action===1) return document.activeElement?.blur();
    const columns = getComputedStyle(cards[0].closest('.grid')).gridTemplateColumns.split(' ').length;
    const delta = ({12:-columns,13:columns,14:-1,15:1})[action]||0;
    const index=active<0?0:Math.min(cards.length-1,Math.max(0,active+delta));
    cards[index].focus();
    cards[index].scrollIntoView({block:'nearest'});
  },75);
  return ()=>clearInterval(timer);
}
