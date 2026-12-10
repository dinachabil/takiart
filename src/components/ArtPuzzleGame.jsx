import React, { useMemo, useState } from 'react';

const SIZE = 3;
const IMAGE = '/images/artworks/artwork-01.jpg';
const makeOrder = () => [5, 1, 8, 2, 6, 0, 7, 3, 4];
const labels = {
  en: { title: 'Assemble the artwork, piece by piece', hint: 'Drag each piece to its matching place. On mobile, tap a piece then its place.', shuffle: 'Shuffle pieces', solved: 'The artwork is complete!', success: 'You brought the image together.', moves: 'PLACED', pieces: 'PIECES' },
  fr: { title: 'Recomposez l’œuvre, pièce par pièce', hint: 'Glissez chaque pièce vers son emplacement. Sur mobile, touchez une pièce puis sa place.', shuffle: 'Mélanger les pièces', solved: 'L’œuvre est reconstituée !', success: 'Vous avez assemblé l’image.', moves: 'POSÉES', pieces: 'PIÈCES' },
  ar: { title: 'ركّبوا اللوحة قطعةً قطعة', hint: 'اسحبوا كل قطعة إلى مكانها. على الهاتف، اضغطوا على القطعة ثم مكانها.', shuffle: 'خلط القطع', solved: 'اكتملت اللوحة الفنية!', success: 'نجحتم في تركيب الصورة.', moves: 'مركّبة', pieces: 'قطع' },
};

// SVG clipping gives each image fragment a recognisable jigsaw silhouette.
function PieceShape({ piece, size = 100 }) {
  const row = Math.floor(piece / SIZE);
  const col = piece % SIZE;
  const id = `jigsaw-${piece}`;
  const d = 'M 8 8 H 34 C 34 -1 66 -1 66 8 H 92 V 34 C 101 34 101 66 92 66 V 92 H 66 C 66 101 34 101 34 92 H 8 V 66 C -1 66 -1 34 8 34 Z';
  return <svg viewBox="0 0 100 100" width={size} height={size} aria-hidden="true">
    <defs><clipPath id={id}><path d={d}/></clipPath></defs>
    <image href={IMAGE} x={-col*100} y={-row*100} width="300" height="300" preserveAspectRatio="none" clipPath={`url(#${id})`}/>
    <path d={d} fill="none" stroke="rgba(255,250,238,.9)" strokeWidth="1.5"/>
  </svg>;
}

export default function ArtPuzzleGame({ lang = 'fr' }) {
  const t = labels[lang] || labels.fr;
  const [order, setOrder] = useState(makeOrder);
  const [placed, setPlaced] = useState({});
  const [selected, setSelected] = useState(null);
  const [dragging, setDragging] = useState(null);
  const done = Object.keys(placed).length === SIZE * SIZE;
  const remaining = useMemo(() => order.filter(piece => !Object.values(placed).includes(piece)), [order, placed]);

  function place(piece, slot) {
    if (done || placed[slot] !== undefined || piece !== slot) return;
    setPlaced(current => ({ ...current, [slot]: piece }));
    setSelected(null);
    setDragging(null);
  }
  function restart() { setOrder(makeOrder().sort(() => Math.random() - .5)); setPlaced({}); setSelected(null); setDragging(null); }

  return <div className="art-puzzle-game" dir={lang === 'ar' ? 'rtl' : 'ltr'}>
    <div className="art-puzzle-game-head"><span>TAKI ART · PUZZLE D’ART</span><span>{Object.keys(placed).length.toString().padStart(2,'0')} / 09 {t.moves}</span></div>
    <h3>{t.title}</h3>
    <div className="jigsaw-board" role="group" aria-label="Jigsaw puzzle board">
      {Array.from({length:9},(_,slot)=><button key={slot} type="button" className={`jigsaw-slot ${placed[slot]!==undefined?'is-filled':''} ${selected!==null?'can-select':''}`} onDragOver={e=>e.preventDefault()} onDrop={()=>dragging!==null&&place(dragging,slot)} onClick={()=>selected!==null&&place(selected,slot)} aria-label={`Puzzle position ${slot+1}`}>
        {placed[slot]!==undefined?<PieceShape piece={placed[slot]}/>:<span>{String(slot+1).padStart(2,'0')}</span>}
      </button>)}
    </div>
    {!done&&<div className="jigsaw-tray" aria-label="Loose puzzle pieces">{remaining.map(piece=><button key={piece} type="button" draggable className={`jigsaw-loose-piece ${selected===piece?'is-selected':''}`} onDragStart={()=>setDragging(piece)} onDragEnd={()=>setDragging(null)} onClick={()=>setSelected(selected===piece?null:piece)} aria-label={`Select puzzle piece ${piece+1}`}><PieceShape piece={piece}/></button>)}</div>}
    <div className="art-puzzle-game-footer"><span>{t.pieces}: {Object.keys(placed).length}/09</span><button type="button" onClick={restart}>{t.shuffle} ↻</button></div>
    <p className={`art-puzzle-feedback${done?' is-done':''}`} aria-live="polite">{done?<><strong>{t.solved}</strong> {t.success}</>:t.hint}</p>
  </div>;
}
