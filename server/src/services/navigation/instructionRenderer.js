import { Types } from 'mongoose';
import { InstructionCache } from '../../models/InstructionCache.js';
import { logger } from '../../utils/logger.js';

const CACHE_TTL_HOURS = 24 * 30; // 30 days — explicit invalidation via cacheInvalidation.js handles correctness

/** Metres to 0.1 m (sums of measured lengths carry float noise). */
const round1 = (m) => Math.round(m * 10) / 10;

function cacheKey(o) {
  return {
    tenantId: new Types.ObjectId(o.tenantId),
    venueId: new Types.ObjectId(o.venueId),
    fromLocationId: o.fromLocation._id,
    toLocationId: o.toLocation._id,
    language: o.language,
    accessible: o.accessible,
  };
}

// Try the InstructionCache first; render and cache on miss.
// All languages use deterministic templates — English, Hindi, Gujarati.
export async function renderRoute(options) {
  const cached = await InstructionCache.findOne(cacheKey(options)).lean();
  if (cached && Array.isArray(cached.steps)) {
    return {
      steps: cached.steps.map((s) => ({ ...s })),
      totalDistanceM: Number(cached.totalDistanceM ?? 0),
      estimatedMinutes: Number(cached.estimatedMinutes ?? 0),
      floorSequence: (cached.floorSequence ?? []).map(String),
      cached: true,
    };
  }

  const skeleton = buildStepSkeleton(options);
  const totalDistanceM = round1(options.path.totalDistanceM);
  const estimatedMinutes = estimateMinutes(skeleton);
  const floorSequence = computeFloorSequence(skeleton);

  const stepTexts = await renderTexts(options, skeleton);

  const steps = skeleton.map((s, i) => ({
    index: i,
    text: stepTexts[i] ?? defaultText(s, options),
    type: s.type,
    distanceM: s.distanceM != null ? round1(s.distanceM) : s.distanceM,
    direction: s.direction,
    landmark: s.landmark,
    fromLocationId: s.fromLocationId,
    toLocationId: s.toLocationId,
    floorId: s.floorId,
  }));

  // Save to cache (best-effort — don't block the response if cache write fails).
  void InstructionCache.updateOne(
    cacheKey(options),
    {
      $set: {
        ...cacheKey(options),
        steps,
        totalDistanceM,
        estimatedMinutes,
        floorSequence: floorSequence.map((f) => new Types.ObjectId(f)),
        expiresAt: new Date(Date.now() + CACHE_TTL_HOURS * 60 * 60 * 1000),
      },
    },
    { upsert: true },
  ).catch((err) => logger.warn({ err }, 'failed to write instruction cache'));

  return { steps, totalDistanceM, estimatedMinutes, floorSequence, cached: false };
}

// Angle (degrees) between two direction vectors above which we call it a turn.
const TURN_THRESHOLD_DEG = 40;

function vecBetween(a, b) {
  return { x: b.x - a.x, y: b.y - a.y };
}

function angleDeg(v1, v2) {
  const dot = v1.x * v2.x + v1.y * v2.y;
  const mag = Math.hypot(v1.x, v1.y) * Math.hypot(v2.x, v2.y);
  if (mag < 1e-9) return 0;
  return Math.acos(Math.max(-1, Math.min(1, dot / mag))) * (180 / Math.PI);
}

function turnSide(v1, v2) {
  // Cross product in screen coords (Y increases downward):
  // positive => clockwise => right turn.
  return v1.x * v2.y - v1.y * v2.x > 0 ? 'right' : 'left';
}

function buildStepSkeleton(o) {
  const skeleton = [];

  // Start.
  skeleton.push({
    type: 'start',
    fromLocationId: String(o.fromLocation._id),
    toLocationId: String(o.fromLocation._id),
    floorId: String(o.fromLocation.floorId),
    fromName: o.fromLocation.name,
    toName: o.fromLocation.name,
    fromFloorName: o.floorsById.get(String(o.fromLocation.floorId))?.name,
    toFloorName: o.floorsById.get(String(o.fromLocation.floorId))?.name,
  });

  // Accumulate consecutive walk edges into one step per turn / named destination.
  // Turns are detected geometrically from location x/y coords (same source the
  // map uses to draw the route) so the text matches the visual path even when
  // edge.direction is not explicitly set.
  let walkAcc = null;
  let prevVec = null; // direction vector of the previous walk edge

  const flushWalk = () => {
    if (walkAcc) {
      skeleton.push(walkAcc);
      walkAcc = null;
    }
  };

  const makeWalkEntry = (step, fromLoc, toLoc) => ({
    type: 'walk',
    distanceM: step.edge.distanceM ?? 0,
    direction: undefined,
    landmark: step.edge.landmark ?? undefined,
    fromLocationId: String(fromLoc._id),
    toLocationId: String(toLoc._id),
    toLocationType: toLoc.type,
    floorId: String(toLoc.floorId),
    fromName: fromLoc.name,
    toName: toLoc.name,
    fromFloorName: o.floorsById.get(String(fromLoc.floorId))?.name,
    toFloorName: o.floorsById.get(String(toLoc.floorId))?.name,
  });

  for (const step of o.path.steps) {
    const fromLoc = o.locationsById.get(step.fromLocationId);
    const toLoc = o.locationsById.get(step.toLocationId);
    if (!fromLoc || !toLoc) continue;

    if (step.edge.type !== 'walk') {
      flushWalk();
      skeleton.push({
        type: step.edge.type,
        distanceM: step.edge.distanceM,
        direction: step.edge.direction ?? undefined,
        landmark: step.edge.landmark ?? undefined,
        fromLocationId: String(fromLoc._id),
        toLocationId: String(toLoc._id),
        floorId: String(toLoc.floorId),
        fromName: fromLoc.name,
        toName: toLoc.name,
        fromFloorName: o.floorsById.get(String(fromLoc.floorId))?.name,
        toFloorName: o.floorsById.get(String(toLoc.floorId))?.name,
      });
      prevVec = null; // reset after floor transition
      continue;
    }

    const curVec = vecBetween(fromLoc, toLoc);

    // Detect turn: prefer explicit edge.direction, fall back to geometry.
    const explicitDir =
      step.edge.direction && step.edge.direction !== 'straight'
        ? step.edge.direction
        : null;

    let detectedTurn = explicitDir;
    if (!detectedTurn && prevVec) {
      const angle = angleDeg(prevVec, curVec);
      if (angle >= TURN_THRESHOLD_DEG) {
        detectedTurn = turnSide(prevVec, curVec);
      }
    }

    if (detectedTurn && walkAcc) {
      // A turn happens at the junction between the previous edge and this one.
      // Mark the accumulated segment with the turn direction, flush it, then
      // start a fresh segment for the current edge.
      walkAcc.direction = detectedTurn;
      flushWalk();
      walkAcc = makeWalkEntry(step, fromLoc, toLoc);
    } else if (walkAcc === null) {
      walkAcc = makeWalkEntry(step, fromLoc, toLoc);
    } else {
      walkAcc.distanceM = (walkAcc.distanceM ?? 0) + (step.edge.distanceM ?? 0);
      walkAcc.toLocationId = String(toLoc._id);
      walkAcc.toLocationType = toLoc.type;
      walkAcc.toName = toLoc.name;
      walkAcc.floorId = String(toLoc.floorId);
      walkAcc.toFloorName = o.floorsById.get(String(toLoc.floorId))?.name;
      if (step.edge.landmark) walkAcc.landmark = step.edge.landmark;
    }

    // Always flush when we reach a real named place (not a plain junction).
    if (toLoc.type !== 'Junction') {
      flushWalk();
    }

    prevVec = curVec;
  }

  flushWalk();

  // Arrive.
  skeleton.push({
    type: 'arrive',
    fromLocationId: String(o.toLocation._id),
    toLocationId: String(o.toLocation._id),
    floorId: String(o.toLocation.floorId),
    fromName: o.toLocation.name,
    toName: o.toLocation.name,
    fromFloorName: o.floorsById.get(String(o.toLocation.floorId))?.name,
    toFloorName: o.floorsById.get(String(o.toLocation.floorId))?.name,
  });

  return skeleton;
}

function defaultText(s, o) {
  switch (s.type) {
    case 'start':
      return `You're at ${s.toName}.`;
    case 'arrive':
      return `You've arrived at ${o.toLocation.name}.`;
    case 'walk': {
      const dist = s.distanceM ? `Walk ${Math.round(s.distanceM)}m` : 'Walk';
      const dir = s.direction && s.direction !== 'straight' ? ` and turn ${s.direction}` : '';
      const lm = s.landmark ? `, past the ${s.landmark}` : '';
      const dest = s.toLocationType !== 'Junction' && s.toName ? `, towards ${s.toName}` : '';
      return `${dist}${dir}${lm}${dest}.`;
    }
    case 'lift':
      return s.toFloorName ? `Take the lift to ${s.toFloorName}.` : 'Take the lift up one floor.';
    case 'stairs':
      return s.toFloorName ? `Take the stairs to ${s.toFloorName}.` : 'Take the stairs.';
    case 'ramp':
      return 'Take the ramp.';
    default:
      return '';
  }
}

function estimateMinutes(skeleton) {
  let seconds = 0;
  for (const s of skeleton) {
    if (s.type === 'walk' || s.type === 'ramp') {
      seconds += s.distanceM ?? 0;
    } else if (s.type === 'lift' || s.type === 'stairs') {
      seconds += 15 + (s.distanceM ?? 0);
    }
  }
  return Math.max(1, Math.round(seconds / 60));
}

function computeFloorSequence(skeleton) {
  const out = [];
  for (const s of skeleton) {
    if (s.floorId && out[out.length - 1] !== s.floorId) out.push(s.floorId);
  }
  return out;
}


const MR_DIR = {
  left: 'डावीकडे', right: 'उजवीकडे',
  'slight-left': 'थोडे डावीकडे', 'slight-right': 'थोडे उजवीकडे',
  'u-turn': 'यू-टर्न',
};

function defaultTextMr(s, o) {
  switch (s.type) {
    case 'start':
      return `तुम्ही ${s.toName} येथे आहात।`;
    case 'arrive':
      return `तुम्ही ${o.toLocation.name} येथे पोहोचलात।`;
    case 'walk': {
      const dist    = s.distanceM ? `${Math.round(s.distanceM)} मीटर ` : '';
      const hasTurn = s.direction && s.direction !== 'straight' && MR_DIR[s.direction];
      const verb    = hasTurn ? `चालत ${MR_DIR[s.direction]} वळा` : 'सरळ चाला';
      const lm      = s.landmark ? `, ${s.landmark} जवळून` : '';
      const dest    = s.toLocationType !== 'Junction' && s.toName ? `, ${s.toName} कडे` : '';
      return `${dist}${verb}${lm}${dest}।`;
    }
    case 'lift':
      return s.toFloorName ? `${s.toFloorName} साठी लिफ्ट घ्या।` : 'वरच्या मजल्यासाठी लिफ्ट घ्या।';
    case 'stairs':
      return s.toFloorName ? `${s.toFloorName} साठी जिना चढा।` : 'जिना चढा।';
    case 'ramp':
      return 'रॅम्पने जा।';
    default:
      return '';
  }
}

const TA_DIR = {
  left: 'இடதுபுறம்', right: 'வலதுபுறம்',
  'slight-left': 'சற்று இடது', 'slight-right': 'சற்று வலது',
  'u-turn': 'யூ-டர்ன்',
};

function defaultTextTa(s, o) {
  switch (s.type) {
    case 'start':
      return `நீங்கள் ${s.toName} இல் இருக்கிறீர்கள்.`;
    case 'arrive':
      return `நீங்கள் ${o.toLocation.name} வந்துவிட்டீர்கள்.`;
    case 'walk': {
      const dist    = s.distanceM ? `${Math.round(s.distanceM)} மீட்டர் ` : '';
      const hasTurn = s.direction && s.direction !== 'straight' && TA_DIR[s.direction];
      const verb    = hasTurn ? `நடந்து ${TA_DIR[s.direction]} திரும்புங்கள்` : 'நேராக நடந்து செல்லுங்கள்';
      const lm      = s.landmark ? `, ${s.landmark} வழியாக` : '';
      const dest    = s.toLocationType !== 'Junction' && s.toName ? `, ${s.toName} நோக்கி` : '';
      return `${dist}${verb}${lm}${dest}.`;
    }
    case 'lift':
      return s.toFloorName ? `${s.toFloorName}க்கு லிஃப்ட் எடுங்கள்.` : 'மேல் மாடிக்கு லிஃப்ட் எடுங்கள்.';
    case 'stairs':
      return s.toFloorName ? `${s.toFloorName}க்கு படிகளில் செல்லுங்கள்.` : 'படிகளில் செல்லுங்கள்.';
    case 'ramp':
      return 'ரேம்பில் செல்லுங்கள்.';
    default:
      return '';
  }
}

const HI_DIR = {
  left: 'बाएं', right: 'दाएं',
  'slight-left': 'थोड़ा बाएं', 'slight-right': 'थोड़ा दाएं',
  'u-turn': 'यू-टर्न',
};

function defaultTextHi(s, o) {
  switch (s.type) {
    case 'start':
      return `आप ${s.toName} पर हैं।`;
    case 'arrive':
      return `आप ${o.toLocation.name} पहुंच गए हैं।`;
    case 'walk': {
      const dist    = s.distanceM ? `${Math.round(s.distanceM)} मीटर ` : '';
      const hasTurn = s.direction && s.direction !== 'straight' && HI_DIR[s.direction];
      const verb    = hasTurn ? `चलकर ${HI_DIR[s.direction]} मुड़ें` : 'सीधे चलें';
      const lm      = s.landmark ? `, ${s.landmark} के पास से` : '';
      const dest    = s.toLocationType !== 'Junction' && s.toName ? `, ${s.toName} की ओर` : '';
      return `${dist}${verb}${lm}${dest}।`;
    }
    case 'lift':
      return s.toFloorName ? `${s.toFloorName} के लिए लिफ्ट लें।` : 'ऊपरी मंजिल के लिए लिफ्ट लें।';
    case 'stairs':
      return s.toFloorName ? `${s.toFloorName} के लिए सीढ़ियां चढ़ें।` : 'सीढ़ियां चढ़ें।';
    case 'ramp':
      return 'रैंप से जाएं।';
    default:
      return '';
  }
}

const GU_DIR = {
  left: 'ડાબે', right: 'જમણે',
  'slight-left': 'થોડું ડાબે', 'slight-right': 'થોડું જમણે',
  'u-turn': 'યુ-ટર્ન',
};

function defaultTextGu(s, o) {
  switch (s.type) {
    case 'start':
      return `તમે ${s.toName} પર છો।`;
    case 'arrive':
      return `તમે ${o.toLocation.name} પહોંચી ગયા છો।`;
    case 'walk': {
      const dist    = s.distanceM ? `${Math.round(s.distanceM)} મીટર ` : '';
      const hasTurn = s.direction && s.direction !== 'straight' && GU_DIR[s.direction];
      const verb    = hasTurn ? `ચાલીને ${GU_DIR[s.direction]} વળો` : 'સીધા ચાલો';
      const lm      = s.landmark ? `, ${s.landmark} પાસેથી` : '';
      const dest    = s.toLocationType !== 'Junction' && s.toName ? `, ${s.toName} તરફ` : '';
      return `${dist}${verb}${lm}${dest}।`;
    }
    case 'lift':
      return s.toFloorName ? `${s.toFloorName} માટે લિફ્ટ લો।` : 'ઉપરના માળ માટે લિફ્ટ લો।';
    case 'stairs':
      return s.toFloorName ? `${s.toFloorName} માટે સીડી ચઢો।` : 'સીડી ચઢો।';
    case 'ramp':
      return 'રેમ્પ પરથી જાઓ।';
    default:
      return '';
  }
}

async function renderTexts(options, skeleton) {
  const lang = (options.language ?? 'en').toLowerCase();
  if (lang === 'hi' || lang === 'hi-in') return skeleton.map((s) => defaultTextHi(s, options));
  if (lang === 'gu' || lang === 'gu-in') return skeleton.map((s) => defaultTextGu(s, options));
  if (lang === 'mr' || lang === 'mr-in') return skeleton.map((s) => defaultTextMr(s, options));
  if (lang === 'ta' || lang === 'ta-in') return skeleton.map((s) => defaultTextTa(s, options));
  return skeleton.map((s) => defaultText(s, options));
}
