// The small and the big rewards in Study: a remembered card flies away (into the day's bar when it finishes a new word),
// and finishing the day's new words deals them out as cards. Without motion for people who ask their device for that.
const RED = '#B8321F', YELLOW = '#FFD071', CREAM = '#FFF6EC', CORAL = '#E2694D', DARK = '#7E2313';
const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const el = (tag, css, text) => { const e = document.createElement(tag); e.style.cssText = css; if(text) e.textContent = text; return e; };

// Call before the next card shows. Returns the function that starts the flight, given the bar segment to land in, if any.
export function liftCard(study, rating){
  const box = study && study.querySelector('.study-card'), back = box && box.querySelector('.flip-card').lastElementChild;
  if(!back || still()) return landing => pop(landing);
  const r = box.getBoundingClientRect(), fly = back.cloneNode(true), page = getComputedStyle(back);
  fly.setAttribute('aria-hidden', 'true'); fly.inert = true;
  Object.assign(fly.style, { position:'fixed', left:`${r.left}px`, top:`${r.top}px`, width:`${r.width}px`, height:`${r.height}px`, boxSizing:'border-box', margin:'0', zIndex:'25',
    transform:'none', visibility:'visible', pointerEvents:'none', color:page.color, fontFamily:page.fontFamily, boxShadow:'0 14px 34px rgba(58,36,32,0.22)', willChange:'transform, opacity' });
  return landing => {
    document.body.append(fly);
    const easy = rating === 'easy', to = landing && landing.getBoundingClientRect();
    const end = to ? [`translate(${to.left + to.width / 2 - r.left - r.width / 2}px, ${to.top + to.height / 2 - r.top - r.height / 2}px) rotate(${easy ? 8 : -4}deg) scale(0.09)`, 0.9]
      : easy ? [`translate(${r.width * 0.35}px, ${-r.bottom - 40}px) rotate(16deg) scale(0.8)`, 1] : [`translate(${innerWidth - r.left + 40}px, -30px) rotate(12deg) scale(0.9)`, 1];
    const a = fly.animate([
      { transform:'none', opacity:1, easing:'cubic-bezier(.3,0,.4,1)' },
      { transform:`translateY(-10px) rotate(${easy ? 3 : -2}deg) scale(1.02)`, opacity:1, offset:0.22, easing:'cubic-bezier(.5,0,.75,.4)' },
      { transform:end[0], opacity:end[1] }
    ], { duration: to ? 460 : 380, fill:'forwards' });
    a.onfinish = a.oncancel = () => { fly.remove(); if(to) pop(landing); };
    box.animate([{ transform:'scale(0.95)', opacity:0.5 }, { transform:'none', opacity:1 }], { duration:260, delay:60, easing:'cubic-bezier(.2,.8,.3,1)', fill:'backwards' });
    if(easy) sparks(r.left + r.width / 2, r.top + r.height * 0.42);
  };
}

// The bar segment a card just landed in.
function pop(seg){
  if(!seg || still()) return;
  seg.animate([{ transform:'none' }, { transform:'scale(1.12, 2.3)' }, { transform:'none' }], { duration:320, easing:'cubic-bezier(.3,1.5,.5,1)' });
}
// Tiny cards in the logo's colors.
function sparks(x, y, n = 8, far = 120, parent = document.body, z = 26){
  for(let i = 0; i < n; i++){
    const angle = Math.PI * 2 * (i + Math.random() * 0.6) / n, d = far * (0.7 + Math.random() * 0.6);
    const s = el('div', `position:fixed; left:${x - 6}px; top:${y - 8}px; width:12px; height:16px; border-radius:3px; background:${[YELLOW, CORAL, RED, YELLOW][i % 4]}; pointer-events:none; z-index:${z};`);
    parent.append(s);
    s.animate([{ transform:'scale(0.3)', opacity:1 }, { transform:`translate(${Math.cos(angle) * d}px, ${Math.sin(angle) * d}px) rotate(${Math.random() * 360 - 180}deg)`, opacity:1, offset:0.6 },
      { transform:`translate(${Math.cos(angle) * d * 1.15}px, ${Math.sin(angle) * d * 1.15 + 40}px) rotate(${Math.random() * 540 - 270}deg)`, opacity:0 }], { duration:650, easing:'cubic-bezier(.1,.7,.4,1)' }).onfinish = () => s.remove();
  }
}

// words: the day's new words. more: how many can be added today. note: what is left today. reviews: how many are left.
export function finishedNewWords({ total, words, note, reviews, onReviews, more, onMore, from }){
  const dlg = el('dialog', `position:fixed; inset:0; width:100%; height:100%; max-width:none; max-height:none; margin:0; padding:0; border:none; background:${RED}; color:${CREAM}; overflow:hidden auto; font-family:inherit;`);
  dlg.className = 'finished'; dlg.setAttribute('aria-labelledby', 'finished-title');
  const col = el('div', 'min-height:100%; box-sizing:border-box; max-width:440px; margin:0 auto; padding:calc(env(safe-area-inset-top) + 28px) 22px calc(env(safe-area-inset-bottom) + 24px); display:flex; flex-direction:column; text-align:center;');
  const table = el('div', 'margin:auto 0; padding:20px 0 26px; display:flex; flex-direction:column; gap:12px;'); table.setAttribute('aria-hidden', 'true');
  const shown = words.slice(0, 10), looks = [[CREAM, RED], [YELLOW, DARK], [CORAL, CREAM]], small = innerHeight < 700, w0 = small ? 62 : 78;
  const rows = [[], [1], [2], [3], [2, 2], [3, 2], [3, 3], [3, 4], [4, 4], [3, 3, 3], [3, 4, 3]][shown.length];
  const spots = rows.flatMap((n, y) => Array.from({ length:n }, (_, x) => ({ x, y })));
  const lines = rows.map(() => { const d = el('div', 'display:flex; justify-content:center; gap:10px;'); table.append(d); return d; });
  const cards = shown.map((w, i) => {
    const n = [...w].length, [bg, ink] = looks[(spots[i].x + spots[i].y) % 3], tilt = [-6, 4, -3, 7, -5, 3, -7, 5, -4, 6][i];
    const c = el('div', `width:${w0}px; height:${w0 * 1.25}px; flex-shrink:0; border-radius:${w0 * 0.19}px; background:${bg}; color:${ink}; display:flex; align-items:center; justify-content:center; padding:4px; box-sizing:border-box; transform:rotate(${tilt}deg); font-family:'Noto Serif SC','PingFang SC','Microsoft YaHei',serif; font-weight:900; line-height:1.15; font-size:${w0 * (n < 2 ? 0.54 : n < 3 ? 0.4 : n < 4 ? 0.28 : n < 5 ? 0.3 : 0.22)}px;`, w);
    c.lang = 'zh-CN'; if(n > 3) c.style.padding = `4px ${w0 * 0.15}px`; c.tilt = tilt; lines[spots[i].y].append(c); return c;
  });
  const title = el('h2', 'margin:0; font-size:32px; line-height:1.15; font-weight:800;', `${total} new ${total === 1 ? 'word' : 'words'} done!`); title.id = 'finished-title';
  const text = el('p', 'margin:10px 0 0; font-size:17px; line-height:1.45; font-weight:600;', note);
  const go = el('button', `margin-top:26px; min-height:56px; border:none; border-radius:18px; background:${YELLOW}; color:#3A2420; font-family:inherit; font-size:18px; font-weight:800; cursor:pointer;`, reviews ? (reviews === 1 ? 'Do my last review' : `Do my ${reviews} reviews`) : 'Done'); go.type = 'button'; go.onclick = () => close(reviews ? onReviews : null);
  const x0 = el('button', `position:absolute; top:calc(env(safe-area-inset-top) + 12px); right:12px; width:44px; height:44px; padding:0; border:none; background:none; color:${CREAM}; cursor:pointer;`); x0.type = 'button'; x0.setAttribute('aria-label', 'Close'); x0.onclick = () => close();
  x0.innerHTML = '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" aria-hidden="true"><path d="M6 6 L18 18 M18 6 L6 18"></path></svg>';
  col.append(table, title, text, go);
  const rest = [title, text, go];
  if(more > 0){
    const again = el('button', `margin-top:10px; min-height:56px; border:2px solid ${CORAL}; border-radius:18px; background:none; color:${CREAM}; font-family:inherit; font-size:17px; font-weight:800; cursor:pointer;`); again.type = 'button';
    const zh = el('span', "font-family:'Noto Serif SC','PingFang SC','Microsoft YaHei',serif; font-weight:900;", '再来！'); zh.lang = 'zh-CN';
    again.append(zh, ` Learn ${more} more`); again.onclick = () => close(onMore);
    const gloss = el('p', 'margin:8px 0 0; font-size:14px; font-weight:600;', '再来 (zài lái) means "again!"');
    col.append(again, gloss); rest.push(again, gloss);
  }
  dlg.append(col, x0); document.body.append(dlg);
  let closing = false;
  function close(then){
    if(closing) return; closing = true;
    const end = () => { dlg.close(); dlg.remove(); then && then(); };
    if(still()) return end();
    const a = dlg.animate([{ opacity:1 }, { opacity:0 }], { duration:180, fill:'forwards' }); a.onfinish = a.oncancel = end;
  }
  dlg.addEventListener('cancel', e => { e.preventDefault(); close(); });
  dlg.addEventListener('keydown', e => e.stopPropagation());
  dlg.showModal(); go.focus({ preventScroll:true });
  if(still()) return;
  const b = from && from.getBoundingClientRect(), x = b ? b.left + b.width / 2 : innerWidth / 2, y = b ? b.top + b.height / 2 : 100;
  // Red spreads from the finished bar, the cards are dealt from the middle, then the words appear.
  dlg.animate([{ clipPath:`circle(0px at ${x}px ${y}px)` }, { clipPath:`circle(${Math.hypot(innerWidth, innerHeight)}px at ${x}px ${y}px)` }], { duration:520, easing:'cubic-bezier(.5,0,.3,1)' });
  const t = table.getBoundingClientRect(), cx = t.left + t.width / 2, cy = t.bottom + 60;
  cards.forEach((c, i) => {
    const r = c.getBoundingClientRect(), dx = cx - r.left - r.width / 2, dy = cy - r.top - r.height / 2;
    c.animate([{ transform:`translate(${dx}px, ${dy}px) rotate(${i % 2 ? 40 : -40}deg) scale(0.4)`, opacity:0 }, { opacity:1, offset:0.3 }, { transform:`rotate(${c.tilt}deg)`, opacity:1 }],
      { duration:480, delay:300 + i * 65, easing:'cubic-bezier(.2,1.25,.4,1)', fill:'backwards' });
  });
  const dealt = 300 + cards.length * 65 + 260;
  setTimeout(() => { if(!closing) sparks(cx, t.top + t.height / 2, 18, Math.min(260, innerWidth * 0.5), dlg, 1); }, dealt);
  rest.forEach((e, i) => e.animate([{ transform:'translateY(16px)', opacity:0 }, { transform:'none', opacity:1 }], { duration:320, delay:dealt - 120 + i * 70, easing:'cubic-bezier(.2,.9,.3,1)', fill:'backwards' }));
}
