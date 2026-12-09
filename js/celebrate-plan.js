export const CELEBRATE = Object.freeze({ narrowWidth: 600, narrowScale: 0.6, maxPieces: 600 });

const VOLLEYS = {
  emerald: [{ at: 0, perSide: 50 }],
  ruby: [{ at: 0, perSide: 85 }, { at: 420, perSide: 43 }],
  diamond: [{ at: 0, perSide: 120 }, { at: 420, perSide: 60 }, { at: 900, perSide: 84 }],
};

export function celebrationPlan(tierId, width) {
  if (typeof tierId !== 'string' || !Object.hasOwn(VOLLEYS, tierId)) return null;
  const narrow = Number.isFinite(width) && width < CELEBRATE.narrowWidth;
  return {
    narrow,
    volleys: VOLLEYS[tierId].map(({ at, perSide }) => ({
      at, perSide: narrow ? Math.round(perSide * CELEBRATE.narrowScale) : perSide,
    })),
  };
}
