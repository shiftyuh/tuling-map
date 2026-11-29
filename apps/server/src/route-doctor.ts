import {
  haversineDistanceKm,
  type HealthCheckIssue,
  type HealthCheckReport,
  type Place,
  type Trip,
} from '@tuling/shared';

function pathDistanceKm(places: Place[]): number {
  let total = 0;
  for (let i = 0; i < places.length - 1; i++) {
    total += haversineDistanceKm(
      { lng: places[i].lngWgs84, lat: places[i].latWgs84 },
      { lng: places[i + 1].lngWgs84, lat: places[i + 1].latWgs84 },
    );
  }
  return total;
}

/**
 * Nearest-neighbor + 2-opt open-path route optimization for a single day (keeps starting stop fixed
 * so morning anchor stays natural, and minimizes total backtracking distance).
 */
function optimizeDayOrder(places: Place[]): Place[] {
  if (places.length <= 2) return [...places];

  // Nearest-neighbor starting from first stop
  const remaining = places.slice(1);
  const route: Place[] = [places[0]];
  while (remaining.length > 0) {
    const last = route[route.length - 1];
    let bestIdx = 0;
    let bestDist = Infinity;
    for (let i = 0; i < remaining.length; i++) {
      const d = haversineDistanceKm(
        { lng: last.lngWgs84, lat: last.latWgs84 },
        { lng: remaining[i].lngWgs84, lat: remaining[i].latWgs84 },
      );
      if (d < bestDist) {
        bestDist = d;
        bestIdx = i;
      }
    }
    route.push(remaining.splice(bestIdx, 1)[0]);
  }

  // 2-opt refinement on open path (keeping index 0 fixed)
  let improved = true;
  let guard = 0;
  while (improved && guard < 30) {
    improved = false;
    guard++;
    for (let i = 1; i < route.length - 1; i++) {
      for (let j = i + 1; j < route.length; j++) {
        const candidate = [
          ...route.slice(0, i),
          ...route.slice(i, j + 1).reverse(),
          ...route.slice(j + 1),
        ];
        if (pathDistanceKm(candidate) + 0.05 < pathDistanceKm(route)) {
          route.splice(0, route.length, ...candidate);
          improved = true;
        }
      }
    }
  }

  return route;
}

const CLOSURE_RISK_PATTERN = /(博物馆|博物院|美术馆|纪念馆|科技馆|故宫|展览馆|文化馆|遗址|艺术馆|熊猫基地)/;

export function runRouteHealthCheck(trip: Trip): HealthCheckReport {
  const issues: HealthCheckIssue[] = [];
  const optimizedDayOrders: Array<{ dayId: string; placeIds: string[] }> = [];
  let score = 100;
  let totalSavedKm = 0;
  let canAutoOptimize = false;

  for (const day of trip.days) {
    const places = day.places;
    if (places.length === 0) {
      optimizedDayOrders.push({ dayId: day.id, placeIds: [] });
      continue;
    }

    // 1. Detour / Backtracking check
    const origKm = pathDistanceKm(places);
    const optPlaces = optimizeDayOrder(places);
    const optKm = pathDistanceKm(optPlaces);
    const savedKm = Math.max(0, origKm - optKm);

    if (places.length >= 3 && savedKm >= 0.8 && savedKm / Math.max(origKm, 0.1) >= 0.14) {
      canAutoOptimize = true;
      totalSavedKm += savedKm;
      score -= Math.min(20, Math.round(savedKm * 3 + 8));
      issues.push({
        id: `detour_${day.id}`,
        dayIndex: day.dayIndex,
        severity: 'warning',
        category: 'detour',
        title: `第 ${day.dayIndex} 天路线存在折返绕路`,
        detail: `当前顺序直线总跨度约 ${origKm.toFixed(1)} km，按地理顺路重排后可少走约 ${savedKm.toFixed(1)} km（建议顺序：${optPlaces.map((p) => p.name).join(' → ')}）。`,
      });
      optimizedDayOrders.push({ dayId: day.id, placeIds: optPlaces.map((p) => p.id) });
    } else {
      optimizedDayOrders.push({ dayId: day.id, placeIds: places.map((p) => p.id) });
    }

    // 2. Pace / Special-forces overload check
    const segDistKm =
      (day.segments ?? []).reduce((sum, s) => sum + s.distanceMeters, 0) / 1000;
    const segDurMin = (day.segments ?? []).reduce((sum, s) => sum + s.durationMinutes, 0);

    if (places.length >= 7 || segDistKm > 35 || segDurMin > 150) {
      score -= 12;
      issues.push({
        id: `pace_${day.id}`,
        dayIndex: day.dayIndex,
        severity: 'warning',
        category: 'pace',
        title: `第 ${day.dayIndex} 天节奏偏“特种兵”`,
        detail: `当天安排了 ${places.length} 站，累计路程约 ${segDistKm.toFixed(1)} km、在途约 ${segDurMin} 分钟。建议精简 1~2 个点，或直接拖拽部分地点到其他天。`,
      });
    }

    // 3. Monday closure / advance booking reminder
    const closureSpots = places.filter((p) => CLOSURE_RISK_PATTERN.test(p.name));
    if (closureSpots.length > 0) {
      issues.push({
        id: `closure_${day.id}`,
        dayIndex: day.dayIndex,
        severity: 'info',
        category: 'closure',
        title: `第 ${day.dayIndex} 天含场馆/热门景区，注意周一闭馆与预约`,
        detail: `涉及「${closureSpots.map((p) => p.name).join('、')}」，多数文博场馆周一闭馆且热门时段需提前在官方小程序预约。`,
      });
    }
  }

  if (issues.length === 0) {
    issues.push({
      id: 'all_good',
      severity: 'good',
      category: 'smooth',
      title: '动线非常顺畅，节奏舒适！',
      detail: '各天站点分布合理、没有明显折返绕路，也没有超负荷排期，放心出发吧。',
    });
  }

  score = Math.max(45, Math.min(100, score));
  const summary =
    score >= 90
      ? '整体路线顺路舒适，几乎没有绕远路。'
      : score >= 75
        ? '整体路线不错，有少量可顺路优化或节奏微调的地方。'
        : '发现明显折返绕路或单日偏赶，建议点击下方「一键顺路重排」。';

  return {
    score,
    summary,
    issues,
    canAutoOptimize,
    savedKmEstimate: Number(totalSavedKm.toFixed(1)),
    optimizedDayOrders,
  };
}
