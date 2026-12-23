
import React, {
  useMemo,
  useState,
  useEffect,
  useRef,
  useId,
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
  Object.fromEntries(INITIAL_PLACED.map(index => [index, index]));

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
    hint: 'Select a piece, then select a square. You can also drag and drop pieces.',
    shuffle: 'Restart puzzle',
    solved: 'The artwork is complete!',
    success: 'You brought the image together.',
    moves: 'PLACED',
    pieces: 'PIECES',
    tray: 'Loose pieces',
  },
  fr: {
    title: 'Recomposez l’œuvre, pièce par pièce',
    hint: 'Sélectionnez une pièce puis une case. Vous pouvez aussi déplacer les pièces.',
    shuffle: 'Recommencer',
    solved: 'L’œuvre est reconstituée !',
    success: 'Vous avez assemblé l’image.',
    moves: 'POSÉES',
    pieces: 'PIÈCES',
    tray: 'Pièces restantes',
  },
  ar: {
    title: 'ركّبوا اللوحة قطعةً قطعة',
    hint: 'اختاروا قطعة ثم اختاروا الخانة. يمكنكم أيضاً سحب القطع وإفلاتها.',
    shuffle: 'إعادة اللعبة',
    solved: 'اكتملت اللوحة الفنية!',
    success: 'نجحتم في تركيب الصورة.',
    moves: 'مركّبة',
    pieces: 'قطع',
    tray: 'القطع المتبقية',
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
  const [dragPosition, setDragPosition] = useState(null);
  const [boardHeight, setBoardHeight] = useState(0);

  const boardRef = useRef(null);
  const trayRef = useRef(null);
  const pointerRef = useRef(null);

  const placedCount = Object.keys(placed).length;

  // The puzzle is solved only when every piece is in its correct position.
  const done = useMemo(
    () =>
      Array.from({ length: TOTAL }, (_, slot) => slot)
        .every(slot => placed[slot] === slot),
    [placed]
  );

  const remaining = useMemo(() => {
    const usedPieces = new Set(Object.values(placed));
    return order.filter(piece => !usedPieces.has(piece));
  }, [order, placed]);

  // Keep the tray height aligned with the board.
  useEffect(() => {
    const board = boardRef.current;
    if (!board) return;

    const updateHeight = () => {
      setBoardHeight(board.getBoundingClientRect().height);
    };

    updateHeight();

    const observer = new ResizeObserver(updateHeight);
    observer.observe(board);

    window.addEventListener('resize', updateHeight);

    return () => {
      observer.disconnect();
      window.removeEventListener('resize', updateHeight);
    };
  }, []);

  // Move a piece from the tray or swap two board pieces.
  const movePiece = (source, targetSlot) => {
    if (!source || done) return;

    setPlaced(current => {
      const next = { ...current };

      if (source.type === 'tray') {
        // Don't allow the same piece to be placed twice.
        if (Object.values(current).includes(source.piece)) {
          return current;
        }

        // If occupied, the previous piece returns to the tray.
        next[targetSlot] = source.piece;
        return next;
      }

      if (source.type === 'board') {
        const sourceSlot = source.slot;

        if (sourceSlot === targetSlot) return current;

        const sourcePiece = next[sourceSlot];
        const targetPiece = next[targetSlot];

        if (sourcePiece === undefined) return current;

        // Swap the two pieces if the target is occupied.
        if (targetPiece !== undefined) {
          next[sourceSlot] = targetPiece;
        } else {
          delete next[sourceSlot];
        }

        next[targetSlot] = sourcePiece;
        return next;
      }

      return current;
    });

    setSelected(null);
    setDragging(null);
    setDragPosition(null);
  };

  // Select a loose piece.
  const selectTrayPiece = piece => {
    setSelected(current =>
      current?.type === 'tray' && current.piece === piece
        ? null
        : { type: 'tray', piece }
    );
  };

  // Select a board piece or place the selected piece.
  const handleSlotClick = slot => {
    if (done) return;

    if (selected) {
      if (selected.type === 'board') {
        movePiece(selected, slot);
      } else {
        movePiece(selected, slot);
      }
      return;
    }

    if (placed[slot] !== undefined) {
      setSelected({
        type: 'board',
        slot,
        piece: placed[slot],
      });
    }
  };

  // Click a tray piece.
  const handleTrayPieceClick = piece => {
    if (done) return;

    if (selected?.type === 'board') {
      movePiece(
        { type: 'tray', piece },
        selected.slot
      );
      return;
    }

    selectTrayPiece(piece);
  };

  // Return a board piece to the tray.
  const returnToTray = slot => {
    if (done) return;

    setPlaced(current => {
      const next = { ...current };
      delete next[slot];
      return next;
    });

    setSelected(null);
    setDragging(null);
  };

  // Clicking an empty part of the tray returns a selected board piece.
  const handleTrayAreaClick = () => {
    if (selected?.type === 'board') {
      returnToTray(selected.slot);
    } else {
      setSelected(null);
    }
  };

  // Restart the puzzle.
  const restart = () => {
    setOrder(shuffleOrder());
    setPlaced(createInitialPlaced());
    setSelected(null);
    setDragging(null);
    setDragPosition(null);
    pointerRef.current = null;
  };

  // Start custom pointer dragging (mouse, pen or touch).
  const startPointerDrag = (event, source) => {
    if (done) return;

    event.preventDefault();

    pointerRef.current = {
      source,
      startX: event.clientX,
      startY: event.clientY,
      x: event.clientX,
      y: event.clientY,
      moved: false,
    };

    setDragging(source);
    setDragPosition({
      x: event.clientX,
      y: event.clientY,
    });
  };

  // Track pointer movement.
  useEffect(() => {
    const handlePointerMove = event => {
      if (!pointerRef.current) return;

      const pointer = pointerRef.current;

      const distance = Math.hypot(
        event.clientX - pointer.startX,
        event.clientY - pointer.startY
      );

      if (distance > 7) {
        pointer.moved = true;
      }

      pointer.x = event.clientX;
      pointer.y = event.clientY;

      setDragPosition({
        x: event.clientX,
        y: event.clientY,
      });
    };

    const handlePointerUp = event => {
      const pointer = pointerRef.current;
      if (!pointer) return;

      pointerRef.current = null;

      const target = document.elementFromPoint(
        event.clientX,
        event.clientY
      );

      const slotElement = target?.closest?.('[data-slot]');
      const trayElement = target?.closest?.('[data-tray]');

      if (pointer.moved) {
        if (slotElement) {
          movePiece(
            pointer.source,
            Number(slotElement.dataset.slot)
          );
        } else if (
          trayElement &&
          pointer.source.type === 'board'
        ) {
          returnToTray(pointer.source.slot);
        }
      } else {
        // A simple tap selects the piece.
        setSelected(pointer.source);
      }

      setDragging(null);
      setDragPosition(null);
    };

    const handlePointerCancel = () => {
      pointerRef.current = null;
      setDragging(null);
      setDragPosition(null);
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    window.addEventListener('pointercancel', handlePointerCancel);

    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('pointercancel', handlePointerCancel);
    };
  }, [done]);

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
          {Array.from({ length: TOTAL }, (_, slot) => {
            const piece = placed[slot];
            const isFilled = piece !== undefined;

            const isSelected =
              selected?.type === 'board' &&
              selected.slot === slot;

            return (
              <button
                key={slot}
                type="button"
                className={[
                  'jigsaw-slot',
                  isFilled ? 'is-filled' : '',
                  selected ? 'can-select' : '',
                  isSelected ? 'is-selected' : '',
                ].join(' ')}
                data-slot={slot}
                onClick={() => handleSlotClick(slot)}
                onDragOver={event => event.preventDefault()}
                onDrop={event => {
                  event.preventDefault();

                  if (dragging) {
                    movePiece(dragging, slot);
                  }
                }}
                onPointerDown={event => {
                  if (isFilled) {
                    startPointerDrag(event, {
                      type: 'board',
                      slot,
                      piece,
                    });
                  }
                }}
                aria-label={`Puzzle position ${slot + 1}`}
              >
                {isFilled ? (
                  <PieceShape piece={piece} />
                ) : (
                  <span>
                    {String(slot + 1).padStart(2, '0')}
                  </span>
                )}

                {isFilled && (
                  <span
                    className="return-piece"
                    title="Return piece to tray"
                    onClick={event => {
                      event.stopPropagation();
                      returnToTray(slot);
                    }}
                  >
                    ×
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Loose pieces */}
        {!done && (
          <div
            ref={trayRef}
            className="jigsaw-tray"
            data-tray="true"
            aria-label={t.tray}
            onClick={handleTrayAreaClick}
            onDragOver={event => event.preventDefault()}
            onDrop={event => {
              event.preventDefault();

              if (dragging?.type === 'board') {
                returnToTray(dragging.slot);
              }
            }}
            style={{
              height: boardHeight ? `${boardHeight}px` : 'auto',
              maxHeight: boardHeight ? `${boardHeight}px` : 'none',
              overflowY: 'auto',
              overflowX: 'hidden',
            }}
          >
            {remaining.map(piece => {
              const isSelected =
                selected?.type === 'tray' &&
                selected.piece === piece;

              return (
                <button
                  key={piece}
                  type="button"
                  draggable
                  className={[
                    'jigsaw-loose-piece',
                    isSelected ? 'is-selected' : '',
                  ].join(' ')}
                  onClick={event => {
                    event.stopPropagation();
                    handleTrayPieceClick(piece);
                  }}
                  onDragStart={() => {
                    setDragging({
                      type: 'tray',
                      piece,
                    });
                  }}
                  onDragEnd={() => setDragging(null)}
                  onPointerDown={event => {
                    startPointerDrag(event, {
                      type: 'tray',
                      piece,
                    });
                  }}
                  aria-label={`Select puzzle piece ${piece + 1}`}
                >
                  <PieceShape piece={piece} />
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Custom dragged piece preview */}
      {dragging && dragPosition && (
        <div
          className="jigsaw-drag-preview"
          style={{
            position: 'fixed',
            left: dragPosition.x - 35,
            top: dragPosition.y - 35,
            width: 70,
            height: 70,
            zIndex: 9999,
            pointerEvents: 'none',
          }}
        >
          <PieceShape piece={dragging.piece} />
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
        className={`art-puzzle-feedback ${done ? 'is-done' : ''}`}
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
