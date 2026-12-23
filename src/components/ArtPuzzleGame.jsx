
import React, {
  useMemo,
  useState,
  useEffect,
  useRef,
  useId
} from 'react';

const SIZE = 8;
const TOTAL = SIZE * SIZE;
const IMAGE = '/images/artworks/puzzel.png';

// 16 pieces already placed correctly
const INITIAL_PLACED = [
  0, 3, 7, 9,
  14, 18, 21, 27,
  32, 36, 41, 45,
  49, 54, 58, 63,
];

const createInitialPlaced = () =>
  Object.fromEntries(
    INITIAL_PLACED.map(index => [index, index])
  );

const shuffleOrder = () => {
  const pieces = Array.from({ length: TOTAL }, (_, i) => i);

  for (let i = pieces.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [pieces[i], pieces[j]] = [pieces[j], pieces[i]];
  }

  return pieces;
};

const labels = {
  en: {
    title: 'Assemble the artwork, piece by piece',
    hint: 'Place each piece in any empty square. Tap a piece, then tap a square.',
    shuffle: 'Restart puzzle',
    solved: 'The artwork is complete!',
    success: 'You brought the image together.',
    moves: 'PLACED',
    pieces: 'PIECES',
  },
  fr: {
    title: 'Recomposez l’œuvre, pièce par pièce',
    hint: 'Placez chaque pièce dans une case libre. Touchez une pièce puis une case.',
    shuffle: 'Recommencer',
    solved: 'L’œuvre est reconstituée !',
    success: 'Vous avez assemblé l’image.',
    moves: 'POSÉES',
    pieces: 'PIÈCES',
  },
  ar: {
    title: 'ركّبوا اللوحة قطعةً قطعة',
    hint: 'ضعوا كل قطعة في أي خانة فارغة. اضغطوا على القطعة ثم الخانة.',
    shuffle: 'إعادة اللعبة',
    solved: 'اكتملت اللوحة الفنية!',
    success: 'نجحتم في تركيب الصورة.',
    moves: 'مركّبة',
    pieces: 'قطع',
  },
};

function PieceShape({ piece }) {
  const row = Math.floor(piece / SIZE);
  const col = piece % SIZE;
  const clipId = useId();

  const d = `
    M 8 8
    H 34
    C 34 -1 66 -1 66 8
    H 92
    V 34
    C 101 34 101 66 92 66
    V 92
    H 66
    C 66 101 34 101 34 92
    H 8
    V 66
    C -1 66 -1 34 8 34
    Z
  `;

  return (
    <svg
      viewBox="0 0 100 100"
      width="100%"
      height="100%"
      aria-hidden="true"
    >
      <defs>
        <clipPath id={clipId}>
          <path d={d} />
        </clipPath>
      </defs>

      <image
        href={IMAGE}
        x={-col * 100}
        y={-row * 100}
        width="800"
        height="800"
        preserveAspectRatio="none"
        clipPath={`url(#${clipId})`}
      />

      <path
        d={d}
        fill="none"
        stroke="rgba(255,250,238,.9)"
        strokeWidth="1.5"
      />
    </svg>
  );
}

export default function ArtPuzzleGame({ lang = 'fr' }) {
  const t = labels[lang] || labels.fr;

  const [order, setOrder] = useState(shuffleOrder);
  const [placed, setPlaced] = useState(createInitialPlaced);
  const [selected, setSelected] = useState(null);
  const [dragging, setDragging] = useState(null);

  const touchRef = useRef(null);
  const boardRef = useRef(null);

  const [touch, setTouch] = useState(null);
  const [boardHeight, setBoardHeight] = useState(0);

  const placedCount = Object.keys(placed).length;
  const done = placedCount === TOTAL;

  // Measure board height and keep tray at the same height
  useEffect(() => {
    const board = boardRef.current;
    if (!board) return;

    const updateHeight = () => {
      setBoardHeight(board.getBoundingClientRect().height);
    };

    updateHeight();

    const observer = new ResizeObserver(updateHeight);
    observer.observe(board);

    return () => observer.disconnect();
  }, []);

  const remaining = useMemo(() => {
    const usedPieces = new Set(Object.values(placed));
    return order.filter(piece => !usedPieces.has(piece));
  }, [order, placed]);

  // Place any piece in any empty slot
  const place = (piece, slot) => {
    if (piece == null || done) return;

    setPlaced(current => {
      if (current[slot] !== undefined) return current;

      return {
        ...current,
        [slot]: piece,
      };
    });

    setSelected(null);
    setDragging(null);
    setTouch(null);
  };

  // Restart puzzle
  function restart() {
    setOrder(shuffleOrder());
    setPlaced(createInitialPlaced());
    setSelected(null);
    setDragging(null);
    setTouch(null);
    touchRef.current = null;
  }

  // Mobile touch
  const startTouch = (e, piece) => {
    e.preventDefault();

    const p = e.touches[0];

    touchRef.current = {
      piece,
      x: p.clientX,
      y: p.clientY,
    };

    setTouch(touchRef.current);
    setSelected(null);
    setDragging(null);
  };

  const moveTouch = (e) => {
    if (!touchRef.current) return;

    e.preventDefault();

    const p = e.touches[0];

    touchRef.current = {
      ...touchRef.current,
      x: p.clientX,
      y: p.clientY,
    };

    setTouch(touchRef.current);
  };

  const endTouch = () => {
    if (!touchRef.current) return;

    const { piece, x, y } = touchRef.current;

    touchRef.current = null;
    setTouch(null);

    const target = document.elementFromPoint(x, y);
    const slotEl = target?.closest?.('[data-slot]');

    if (slotEl) {
      place(piece, Number(slotEl.dataset.slot));
    }
  };

  useEffect(() => {
    window.addEventListener('touchmove', moveTouch, {
      passive: false,
    });

    window.addEventListener('touchend', endTouch);

    return () => {
      window.removeEventListener('touchmove', moveTouch);
      window.removeEventListener('touchend', endTouch);
    };
  }, []);

  return (
    <div
      className="art-puzzle-game"
      style={{ position: 'relative' }}
      dir={lang === 'ar' ? 'rtl' : 'ltr'}
    >
      {/* Header */}
      <div className="art-puzzle-game-head">
        <span>TAKI ART · PUZZLE D’ART</span>

        <span>
          {String(placedCount).padStart(2, '0')}
          {' / 64 '}
          {t.moves}
        </span>
      </div>

      <h3>{t.title}</h3>

      {/* Board and tray */}
      <div className="jigsaw-layout">

        {/* Puzzle board */}
        <div
          ref={boardRef}
          className="jigsaw-board"
          role="group"
          aria-label="Jigsaw puzzle board"
        >
          {Array.from({ length: TOTAL }, (_, slot) => (
            <button
              key={slot}
              type="button"
              className={`jigsaw-slot ${
                placed[slot] !== undefined ? 'is-filled' : ''
              } ${selected !== null ? 'can-select' : ''}`}
              data-slot={slot}
              onDragOver={e => e.preventDefault()}
              onDrop={() => {
                if (dragging !== null) {
                  place(dragging, slot);
                }
              }}
              onClick={() => {
                if (selected !== null) {
                  place(selected, slot);
                }
              }}
              aria-label={`Puzzle position ${slot + 1}`}
            >
              {placed[slot] !== undefined ? (
                <PieceShape piece={placed[slot]} />
              ) : (
                <span>{String(slot + 1).padStart(2, '0')}</span>
              )}
            </button>
          ))}
        </div>

        {/* Loose pieces */}
        {!done && (
          <div
            className="jigsaw-tray"
            aria-label="Loose puzzle pieces"
            style={{
              height: boardHeight ? `${boardHeight}px` : 'auto',
              maxHeight: boardHeight ? `${boardHeight}px` : 'none',
              overflowY: 'auto',
              overflowX: 'hidden',
            }}
          >
            {remaining.map(piece => (
              <button
                key={piece}
                type="button"
                draggable
                className={`jigsaw-loose-piece ${
                  selected === piece ? 'is-selected' : ''
                }`}
                onDragStart={() => setDragging(piece)}
                onDragEnd={() => setDragging(null)}
                onTouchStart={e => startTouch(e, piece)}
                onClick={() => {
                  setSelected(selected === piece ? null : piece);
                }}
                aria-label={`Select puzzle piece ${piece + 1}`}
              >
                <PieceShape piece={piece} />
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Touch dragged piece */}
      {touch && (
        <div
          style={{
            position: 'fixed',
            left: touch.x - 35,
            top: touch.y - 35,
            width: 70,
            height: 70,
            zIndex: 999,
            pointerEvents: 'none',
          }}
        >
          <PieceShape piece={touch.piece} />
        </div>
      )}

      {/* Footer */}
      <div className="art-puzzle-game-footer">
        <span>
          {t.pieces}: {placedCount}/64
        </span>

        <button type="button" onClick={restart}>
          {t.shuffle} ↻
        </button>
      </div>

      {/* Feedback */}
      <p
        className={`art-puzzle-feedback ${
          done ? 'is-done' : ''
        }`}
        aria-live="polite"
      >
        {done ? (
          <>
            <strong>{t.solved}</strong> {t.success}
          </>
        ) : (
          t.hint
        )}
      </p>
    </div>
  );
}
