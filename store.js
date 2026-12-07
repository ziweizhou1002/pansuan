(function (global) {
  'use strict';

  var STORAGE_KEY = 'pansuan_v1';
  var DATA = global.PANSUAN_DATA;
  var SAFE_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
  var DATE_KEY_RE = /^\d{4}-\d{2}-\d{2}$/;

  var storageError = false;
  var previousStateBackup = null;

  function round1(val) {
    return Math.round(val * 10) / 10;
  }

  function uid(prefix) {
    return (prefix || 'id') + '_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6);
  }

  function sanitizeId(val, prefix) {
    var s = typeof val === 'string' ? val.trim() : '';
    return SAFE_ID_RE.test(s) ? s : uid(prefix || 'id');
  }

  function clampNum(val, min, max, fallback) {
    var n = Number(val);
    if (!isFinite(n)) return fallback;
    if (n < min) return min;
    if (n > max) return max;
    return n;
  }

  function safeStr(val, fallback, maxLen) {
    var s = val !== undefined && val !== null ? String(val).trim() : '';
    if (!s) return fallback || '';
    return maxLen && s.length > maxLen ? s.slice(0, maxLen) : s;
  }

  function formatDateKey(dateObj) {
    var y = dateObj.getFullYear();
    var m = String(dateObj.getMonth() + 1).padStart(2, '0');
    var d = String(dateObj.getDate()).padStart(2, '0');
    return y + '-' + m + '-' + d;
  }

  function getTodayKey() {
    return formatDateKey(new Date());
  }

  function parseDateKey(dateKey) {
    var parts = String(dateKey || '').split('-');
    if (parts.length !== 3) return new Date();
    return new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]), 0, 0, 0, 0);
  }

  function shiftDateKey(dateKey, deltaDays) {
    var d = parseDateKey(dateKey);
    d.setDate(d.getDate() + deltaDays);
    return formatDateKey(d);
  }

  function formatShortDate(dateKey) {
    var d = parseDateKey(dateKey);
    var m = String(d.getMonth() + 1).padStart(2, '0');
    var day = String(d.getDate()).padStart(2, '0');
    var weeks = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
    return m + '.' + day + ' ' + weeks[d.getDay()];
  }

  function formatAxisDate(dateKey) {
    var d = parseDateKey(dateKey);
    return (d.getMonth() + 1) + '/' + d.getDate();
  }

  function emptyMeals() {
    return { breakfast: [], lunch: [], dinner: [], snack: [] };
  }

  function sanitizeDish(rawDish, idRemap) {
    if (!rawDish || typeof rawDish !== 'object') return null;
    var origId = typeof rawDish.id === 'string' ? rawDish.id.trim() : '';
    var safeId = sanitizeId(origId, 'custom');
    if (origId && origId !== safeId && idRemap) {
      idRemap[origId] = safeId;
    }

    var cat = safeStr(rawDish.category, 'veg', 20);
    if (cat === 'dorm') cat = 'instant';
    if (['staple', 'protein', 'veg', 'drink', 'instant'].indexOf(cat) === -1) cat = 'veg';

    var tag = safeStr(rawDish.tag, 'neutral', 16);
    if (['rec', 'warn', 'avoid', 'neutral'].indexOf(tag) === -1) tag = 'neutral';

    var meals = Array.isArray(rawDish.meals)
      ? rawDish.meals.filter(function (m) {
          return ['breakfast', 'lunch', 'dinner', 'snack'].indexOf(m) !== -1;
        })
      : [];
    if (meals.length === 0) meals = ['breakfast', 'lunch', 'dinner', 'snack'];

    return {
      id: safeId,
      name: safeStr(rawDish.name, '自定义菜品', 40),
      category: cat,
      meals: meals,
      unit: safeStr(rawDish.unit, '1份', 30),
      kcal: Math.round(clampNum(rawDish.kcal, 0, 5000, 0)),
      protein: round1(clampNum(rawDish.protein, 0, 500, 0)),
      carbs: round1(clampNum(rawDish.carbs, 0, 500, 0)),
      fat: round1(clampNum(rawDish.fat, 0, 500, 0)),
      oily: Boolean(rawDish.oily),
      rinseFat: typeof rawDish.rinseFat === 'number' && isFinite(rawDish.rinseFat)
        ? round1(clampNum(rawDish.rinseFat, 0, 50, 0))
        : undefined,
      price: round1(clampNum(rawDish.price, 0, 500, 0)),
      tag: tag,
      note: safeStr(rawDish.note, '自定义添加', 80),
      isCustom: true
    };
  }

  function cloneMeals(meals, idRemap) {
    var out = emptyMeals();
    if (!meals || typeof meals !== 'object') return out;
    ['breakfast', 'lunch', 'dinner', 'snack'].forEach(function (mealId) {
      var list = Array.isArray(meals[mealId]) ? meals[mealId] : [];
      out[mealId] = list
        .filter(function (item) { return item && typeof item === 'object'; })
        .map(function (item) {
          var rawDishId = typeof item.dishId === 'string' ? item.dishId.trim() : '';
          var mappedDishId = (idRemap && idRemap[rawDishId]) || sanitizeId(rawDishId, 'dish');
          var hasPrice = item.priceOverride !== undefined && item.priceOverride !== null && isFinite(Number(item.priceOverride));
          return {
            id: sanitizeId(item.id, 'entry'),
            dishId: mappedDishId,
            qty: round1(clampNum(item.qty, 0.5, 10, 1)),
            rinsed: Boolean(item.rinsed),
            priceOverride: hasPrice ? round1(clampNum(item.priceOverride, 0, 500, 0)) : null
          };
        });
    });
    return out;
  }

  function countMealItems(mealsObj) {
    if (!mealsObj) return 0;
    var total = 0;
    ['breakfast', 'lunch', 'dinner', 'snack'].forEach(function (mealId) {
      total += (mealsObj[mealId] || []).length;
    });
    return total;
  }

  function calcRecommendedTargets(gender, weight, goal) {
    var w = clampNum(weight, 35, 180, 70);
    var g = gender === 'female' ? 'female' : 'male';
    var mode = goal === 'maintain' || goal === 'bulk' ? goal : 'cut';

    var kcalMap = {
      male: { cut: 25, maintain: 30, bulk: 34 },
      female: { cut: 22, maintain: 27, bulk: 31 }
    };
    var proteinMap = {
      male: { cut: 1.8, maintain: 1.5, bulk: 1.9 },
      female: { cut: 1.6, maintain: 1.4, bulk: 1.7 }
    };

    var rawKcal = w * kcalMap[g][mode];
    var kcalTarget = Math.max(1200, Math.round(rawKcal / 50) * 50);

    var rawProtein = w * proteinMap[g][mode];
    var proteinTarget = Math.max(50, Math.round(rawProtein / 5) * 5);

    return {
      kcalTarget: kcalTarget,
      proteinTarget: proteinTarget
    };
  }

  function getDefaultState() {
    var rec = calcRecommendedTargets('male', 70, 'cut');
    return {
      profile: {
        gender: 'male',
        weight: 70,
        goal: 'cut',
        kcalTarget: rec.kcalTarget,
        proteinTarget: rec.proteinTarget,
        dayCount: 1
      },
      meals: emptyMeals(),
      history: {},
      customDishes: [],
      archivedCustomDishes: [],
      dishPrices: {},
      lastMeals: null,
      templates: [],
      cardPrefs: {
        theme: 'paper',
        showCost: true,
        siteUrl: 'ziweizhou1002.github.io/pansuan'
      }
    };
  }

  var activeDate = getTodayKey();
  var state = loadState();

  function syncActiveMealsFromHistory(baseObj) {
    var rec = baseObj.history && baseObj.history[activeDate];
    baseObj.meals = rec && rec.meals ? cloneMeals(rec.meals) : emptyMeals();
  }

  function migrateParsedState(parsed) {
    var base = getDefaultState();
    var today = getTodayKey();
    var idRemap = {};

    if (parsed.profile && typeof parsed.profile === 'object') {
      var p = parsed.profile;
      base.profile = {
        gender: p.gender === 'female' ? 'female' : 'male',
        weight: round1(clampNum(p.weight, 35, 180, base.profile.weight)),
        goal: p.goal === 'maintain' || p.goal === 'bulk' ? p.goal : 'cut',
        kcalTarget: Math.round(clampNum(p.kcalTarget, 1000, 5000, base.profile.kcalTarget)),
        proteinTarget: Math.round(clampNum(p.proteinTarget, 30, 300, base.profile.proteinTarget)),
        dayCount: Math.round(clampNum(p.dayCount, 1, 999, 1))
      };
    }

    if (Array.isArray(parsed.customDishes)) {
      parsed.customDishes.forEach(function (d) {
        var clean = sanitizeDish(d, idRemap);
        if (clean) base.customDishes.push(clean);
      });
    }

    if (Array.isArray(parsed.archivedCustomDishes)) {
      parsed.archivedCustomDishes.forEach(function (d) {
        var clean = sanitizeDish(d, idRemap);
        if (clean) base.archivedCustomDishes.push(clean);
      });
    }

    if (parsed.dishPrices && typeof parsed.dishPrices === 'object') {
      Object.keys(parsed.dishPrices).forEach(function (k) {
        var mappedKey = idRemap[k] || (SAFE_ID_RE.test(k) ? k : null);
        if (mappedKey) {
          base.dishPrices[mappedKey] = round1(clampNum(parsed.dishPrices[k], 0, 500, 0));
        }
      });
    }

    if (parsed.lastMeals && typeof parsed.lastMeals === 'object') {
      base.lastMeals = cloneMeals(parsed.lastMeals, idRemap);
    }

    if (Array.isArray(parsed.templates)) {
      base.templates = parsed.templates
        .filter(function (tpl) { return tpl && typeof tpl === 'object'; })
        .map(function (tpl, idx) {
          return {
            id: sanitizeId(tpl.id, 'tpl'),
            name: safeStr(tpl.name, '常用搭配 ' + (idx + 1), 32),
            meals: cloneMeals(tpl.meals, idRemap)
          };
        });
    }

    if (parsed.cardPrefs && typeof parsed.cardPrefs === 'object') {
      var cp = parsed.cardPrefs;
      var theme = cp.theme === 'oat' || cp.theme === 'ink' ? cp.theme : 'paper';
      base.cardPrefs = {
        theme: theme,
        showCost: cp.showCost !== false,
        siteUrl: safeStr(cp.siteUrl, 'ziweizhou1002.github.io/pansuan', 60)
      };
    }

    if (parsed.history && typeof parsed.history === 'object') {
      Object.keys(parsed.history).forEach(function (dateKey) {
        if (!DATE_KEY_RE.test(dateKey)) return;
        var entry = parsed.history[dateKey];
        if (entry && entry.meals && countMealItems(entry.meals) > 0) {
          base.history[dateKey] = {
            meals: cloneMeals(entry.meals, idRemap),
            isDemo: Boolean(entry.isDemo)
          };
        }
      });
    }

    if (parsed.meals && countMealItems(parsed.meals) > 0 && !base.history[today]) {
      base.history[today] = {
        meals: cloneMeals(parsed.meals, idRemap),
        isDemo: false
      };
    }

    syncActiveMealsFromHistory(base);
    return base;
  }

  function loadState() {
    var base = getDefaultState();
    try {
      var raw = global.localStorage.getItem(STORAGE_KEY);
      if (!raw) return base;
      var parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object') return base;
      return migrateParsedState(parsed);
    } catch (e) {
      return base;
    }
  }

  function saveState() {
    try {
      global.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      storageError = false;
    } catch (e) {
      storageError = true;
    }
  }

  function syncActiveDayToHistory() {
    if (!state.history) state.history = {};
    if (countMealItems(state.meals) > 0) {
      state.history[activeDate] = {
        meals: cloneMeals(state.meals),
        isDemo: false
      };
    } else {
      delete state.history[activeDate];
    }
  }

  function getActiveDate() {
    return activeDate;
  }

  function setActiveDate(dateKey) {
    var today = getTodayKey();
    var target = DATE_KEY_RE.test(String(dateKey || '')) ? String(dateKey) : today;
    if (target > today) target = today;
    activeDate = target;
    syncActiveMealsFromHistory(state);
    return activeDate;
  }

  function getAllDishes() {
    return DATA.DISHES.concat(state.customDishes);
  }

  function getDishById(dishId) {
    var builtIn = DATA.DISHES;
    for (var i = 0; i < builtIn.length; i++) {
      if (builtIn[i].id === dishId) return builtIn[i];
    }
    var custom = state.customDishes;
    for (var j = 0; j < custom.length; j++) {
      if (custom[j].id === dishId) return custom[j];
    }
    var archived = state.archivedCustomDishes || [];
    for (var k = 0; k < archived.length; k++) {
      if (archived[k].id === dishId) return archived[k];
    }
    return null;
  }

  function getDishPrice(dish) {
    if (!dish) return 0;
    var custom = state.dishPrices && state.dishPrices[dish.id];
    if (custom !== undefined && custom !== null && isFinite(Number(custom))) {
      return round1(clampNum(custom, 0, 500, 0));
    }
    return round1(clampNum(dish.price || 0, 0, 500, 0));
  }

  function calcEntryStats(entry) {
    var dish = getDishById(entry.dishId);
    if (!dish) {
      return {
        dish: null,
        kcal: 0,
        protein: 0,
        carbs: 0,
        fat: 0,
        fatSaved: 0,
        kcalSaved: 0,
        cost: 0,
        unitPrice: 0,
        rinsedApplied: false
      };
    }

    var qty = clampNum(entry.qty, 0, 10, 0);
    var rawKcal = dish.kcal * qty;
    var rawProtein = dish.protein * qty;
    var rawCarbs = dish.carbs * qty;
    var rawFat = dish.fat * qty;

    var rinsedApplied = Boolean(dish.oily && entry.rinsed);
    var perUnitRinse = typeof dish.rinseFat === 'number'
      ? dish.rinseFat
      : Math.min(dish.fat * 0.25, 4);
    var fatSaved = rinsedApplied ? Math.min(rawFat, perUnitRinse * qty) : 0;
    var fat = Math.max(0, rawFat - fatSaved);
    var kcalSaved = rinsedApplied ? Math.round(fatSaved * 9) : 0;
    var kcal = Math.max(0, Math.round(rawKcal - kcalSaved));

    var unitPrice = entry.priceOverride !== undefined && entry.priceOverride !== null && isFinite(Number(entry.priceOverride))
      ? clampNum(entry.priceOverride, 0, 500, 0)
      : getDishPrice(dish);
    var cost = unitPrice * qty;

    return {
      dish: dish,
      kcal: kcal,
      protein: round1(rawProtein),
      carbs: round1(rawCarbs),
      fat: round1(fat),
      fatSaved: round1(fatSaved),
      kcalSaved: kcalSaved,
      cost: round1(cost),
      unitPrice: round1(unitPrice),
      rinsedApplied: rinsedApplied
    };
  }

  function calcTotalsForMeals(mealsObj) {
    var byMeal = {};
    var totalKcal = 0;
    var totalProtein = 0;
    var totalCarbs = 0;
    var totalFat = 0;
    var totalCost = 0;
    var totalCount = 0;
    var totalFatSaved = 0;
    var totalKcalSaved = 0;
    var totalRinseCount = 0;

    DATA.MEALS.forEach(function (m) {
      var list = (mealsObj && mealsObj[m.id]) || [];
      var mKcal = 0;
      var mProtein = 0;
      var mCarbs = 0;
      var mFat = 0;
      var mCost = 0;
      var items = [];

      list.forEach(function (entry) {
        var stats = calcEntryStats(entry);
        if (!stats.dish) return;
        mKcal += stats.kcal;
        mProtein += stats.protein;
        mCarbs += stats.carbs;
        mFat += stats.fat;
        mCost += stats.cost;
        totalFatSaved += stats.fatSaved;
        totalKcalSaved += stats.kcalSaved;
        if (stats.rinsedApplied) totalRinseCount += 1;
        items.push({ entry: entry, stats: stats });
      });

      byMeal[m.id] = {
        id: m.id,
        label: m.label,
        kcal: Math.round(mKcal),
        protein: round1(mProtein),
        carbs: round1(mCarbs),
        fat: round1(mFat),
        cost: round1(mCost),
        count: items.length,
        items: items
      };

      totalKcal += mKcal;
      totalProtein += mProtein;
      totalCarbs += mCarbs;
      totalFat += mFat;
      totalCost += mCost;
      totalCount += items.length;
    });

    return {
      kcal: Math.round(totalKcal),
      protein: round1(totalProtein),
      carbs: round1(totalCarbs),
      fat: round1(totalFat),
      cost: round1(totalCost),
      count: totalCount,
      fatSaved: round1(totalFatSaved),
      kcalSaved: Math.round(totalKcalSaved),
      rinseCount: totalRinseCount,
      byMeal: byMeal
    };
  }

  function calcTotals() {
    return calcTotalsForMeals(state.meals);
  }

  function fmtScaledNum(num) {
    var r = round1(num);
    return Number.isInteger(r) ? String(r) : String(r);
  }

  function formatScaledUnit(unitText, qty) {
    var raw = String(unitText || '');
    var q = Number(qty);
    if (!raw || !isFinite(q) || q === 1 || q <= 0) return raw;

    var changed = false;
    var out = raw.replace(/^(\d+(?:\.\d+)?)/, function (_, n) {
      changed = true;
      return fmtScaledNum(Number(n) * q);
    });
    out = out.replace(/(\d+(?:\.\d+)?)(\s*(?:kg|ml|mL|g|克|毫升))/g, function (_, n, unit) {
      changed = true;
      return fmtScaledNum(Number(n) * q) + unit;
    });
    if (!changed) {
      return raw + ' ×' + fmtScaledNum(q);
    }
    return out;
  }

  var PROTEIN_SUPPLY_ITEMS = [
    { id: 'egg1', label: '1 个鸡蛋', protein: 6.5, group: 'egg', kcal: 70 },
    { id: 'milk1', label: '1 杯牛奶', protein: 8, group: 'milk', kcal: 120 },
    { id: 'whey_half', label: '半勺蛋白粉', protein: 12, group: 'whey', kcal: 60 },
    { id: 'egg2', label: '2 个鸡蛋', protein: 13, group: 'egg', kcal: 140 },
    { id: 'chicken1', label: '1 袋 100g 即食鸡胸肉', protein: 22, group: 'chicken', kcal: 120 },
    { id: 'whey1', label: '1 勺蛋白粉', protein: 25, group: 'whey', kcal: 120 }
  ];

  function buildSupplyCandidates() {
    var list = [];
    for (var i = 0; i < PROTEIN_SUPPLY_ITEMS.length; i++) {
      var s = PROTEIN_SUPPLY_ITEMS[i];
      list.push({
        label: s.label,
        protein: s.protein,
        kcal: s.kcal,
        count: 1,
        primaryGroup: s.group
      });
    }
    for (var a = 0; a < PROTEIN_SUPPLY_ITEMS.length; a++) {
      for (var b = a + 1; b < PROTEIN_SUPPLY_ITEMS.length; b++) {
        var first = PROTEIN_SUPPLY_ITEMS[a];
        var second = PROTEIN_SUPPLY_ITEMS[b];
        if (first.group === second.group) continue;
        var hi = first.protein >= second.protein ? first : second;
        var lo = first.protein >= second.protein ? second : first;
        list.push({
          label: hi.label + ' + ' + lo.label,
          protein: round1(hi.protein + lo.protein),
          kcal: hi.kcal + lo.kcal,
          count: 2,
          primaryGroup: hi.group
        });
      }
    }
    list.push({
      label: '2 袋 100g 即食鸡胸肉',
      protein: 44,
      kcal: 240,
      count: 2,
      primaryGroup: 'chicken'
    });
    list.push({
      label: '2 勺蛋白粉',
      protein: 50,
      kcal: 240,
      count: 2,
      primaryGroup: 'whey'
    });
    return list;
  }

  var SUPPLY_CANDIDATES = buildSupplyCandidates();

  function formatSupplyOpt(cand) {
    return cand.label + '（约 ' + fmtScaledNum(cand.protein) + 'g）';
  }

  function getProteinAdvice(totals, profile) {
    var protTarget = clampNum(profile && profile.proteinTarget, 30, 300, 125);
    var kcalTarget = clampNum(profile && profile.kcalTarget, 1000, 5000, 1750);
    var proteinGap = round1(protTarget - totals.protein);
    var kcalLeft = Math.round(kcalTarget - totals.kcal);

    if (totals.count === 0) {
      return {
        status: 'empty',
        text: '先选几样菜，实时看还差多少蛋白'
      };
    }

    if (proteinGap <= 0) {
      var overText = kcalLeft >= 0
        ? '蛋白已达标，热量还余 ' + kcalLeft + ' kcal 空间'
        : '蛋白已达标，热量超出 ' + Math.abs(kcalLeft) + ' kcal（可留意主食与过水控油）';
      return {
        status: 'done',
        text: overText
      };
    }

    if (proteinGap <= 3) {
      var nearHint = kcalLeft >= 0
        ? '；热量还余 ' + kcalLeft + ' kcal'
        : '；热量已超 ' + Math.abs(kcalLeft) + ' kcal';
      return {
        status: 'done',
        text: '蛋白基本达标（仅差 ' + fmtScaledNum(proteinGap) + 'g），无需额外补给' + nearHint
      };
    }

    function scoreCand(c) {
      var diff = c.protein - proteinGap;
      var overPenalty = diff > 5 ? diff * 2.5 : Math.abs(diff);
      var countPenalty = (c.count - 1) * 1.2;
      var surplusBias = diff > 0 ? 0.1 : 0;
      var kcalBias = kcalLeft < 120 ? (c.kcal / 1000) : 0;
      return overPenalty + countPenalty + surplusBias + kcalBias;
    }

    var pool = [];
    if (proteinGap >= 20 && proteinGap <= 30) {
      pool = SUPPLY_CANDIDATES.filter(function (c) {
        var diff = c.protein - proteinGap;
        return c.count === 1 && diff >= -3 && diff <= 5;
      });
      if (pool.length === 0) {
        pool = SUPPLY_CANDIDATES.filter(function (c) {
          var diff = c.protein - proteinGap;
          return c.count === 1 && diff >= -5 && diff <= 5;
        });
      }
    }

    if (pool.length === 0) {
      pool = SUPPLY_CANDIDATES.filter(function (c) {
        var diff = c.protein - proteinGap;
        return diff >= -3 && diff <= 5;
      });
    }

    var usedFallback = false;
    if (pool.length === 0) {
      usedFallback = true;
      pool = SUPPLY_CANDIDATES.slice();
    }

    pool.sort(function (a, b) {
      return scoreCand(a) - scoreCand(b);
    });

    var best = pool[0];
    var alt = null;
    if (!usedFallback) {
      for (var i = 1; i < pool.length; i++) {
        var cand = pool[i];
        var candDiff = cand.protein - proteinGap;
        var diffWindowOk = (proteinGap >= 20 && proteinGap <= 30)
          ? (cand.count === 1 && candDiff >= -5 && candDiff <= 5)
          : (candDiff >= -3 && candDiff <= 5);
        if (!diffWindowOk) continue;
        if (Math.abs(cand.protein - proteinGap) - Math.abs(best.protein - proteinGap) <= 2.5) {
          if (!alt) alt = cand;
          if (cand.primaryGroup !== best.primaryGroup) {
            alt = cand;
            break;
          }
        }
      }
    }

    var suggestion = '补 ' + formatSupplyOpt(best) + (alt ? '，或 ' + formatSupplyOpt(alt) : '');
    if (best.protein < proteinGap - 5) {
      suggestion += '（剩余缺口建议下一餐正餐补齐）';
    }

    var kcalHint = kcalLeft >= 120
      ? '；热量还余 ' + kcalLeft + ' kcal'
      : kcalLeft >= 0
        ? '；热量余量偏紧（剩 ' + kcalLeft + ' kcal），优先选蛋白粉或即食鸡胸'
        : '；热量已超 ' + Math.abs(kcalLeft) + ' kcal，建议靠蛋白粉或鸡胸补齐并把油菜过水';

    return {
      status: 'gap',
      text: '蛋白还差 ' + fmtScaledNum(proteinGap) + 'g：' + suggestion + kcalHint
    };
  }

  function findMealEntry(mealId, dishId) {
    var list = state.meals[mealId] || [];
    for (var i = 0; i < list.length; i++) {
      if (list[i].dishId === dishId) return list[i];
    }
    return null;
  }

  function snapshotIfNonEmpty() {
    if (countMealItems(state.meals) > 0) {
      state.lastMeals = cloneMeals(state.meals);
    }
  }

  function lockMissingPricesOnMeals(mealsObj) {
    ['breakfast', 'lunch', 'dinner', 'snack'].forEach(function (mealId) {
      (mealsObj[mealId] || []).forEach(function (entry) {
        if (entry.priceOverride === null || entry.priceOverride === undefined) {
          var dish = getDishById(entry.dishId);
          if (dish) entry.priceOverride = getDishPrice(dish);
        }
      });
    });
  }

  function stepDishQty(mealId, dishId, delta) {
    if (!state.meals[mealId]) return;
    var dish = getDishById(dishId);
    if (!dish) return;
    var list = state.meals[mealId];
    var idx = -1;
    for (var i = 0; i < list.length; i++) {
      if (list[i].dishId === dishId) {
        idx = i;
        break;
      }
    }

    if (idx === -1) {
      if (delta > 0) {
        list.push({
          id: uid('entry'),
          dishId: dishId,
          qty: 1,
          rinsed: false,
          priceOverride: getDishPrice(dish)
        });
      }
    } else {
      var current = Number(list[idx].qty) || 0;
      var next = round1(current + (delta > 0 ? 0.5 : -0.5));
      if (next <= 0) {
        list.splice(idx, 1);
      } else {
        list[idx].qty = Math.min(10, next);
      }
    }

    snapshotIfNonEmpty();
    syncActiveDayToHistory();
    saveState();
  }

  function setEntryQty(mealId, entryId, qty) {
    var list = state.meals[mealId] || [];
    for (var i = 0; i < list.length; i++) {
      if (list[i].id === entryId) {
        if (qty <= 0) {
          list.splice(i, 1);
        } else {
          list[i].qty = round1(clampNum(qty, 0.5, 10, 1));
        }
        break;
      }
    }
    snapshotIfNonEmpty();
    syncActiveDayToHistory();
    saveState();
  }

  function toggleEntryRinse(mealId, entryId) {
    var list = state.meals[mealId] || [];
    for (var i = 0; i < list.length; i++) {
      if (list[i].id === entryId) {
        list[i].rinsed = !list[i].rinsed;
        break;
      }
    }
    snapshotIfNonEmpty();
    syncActiveDayToHistory();
    saveState();
  }

  function setDishPrice(dishId, price) {
    var normalized = round1(clampNum(price, 0, 500, 0));
    if (!state.dishPrices) state.dishPrices = {};
    state.dishPrices[dishId] = normalized;

    ['breakfast', 'lunch', 'dinner', 'snack'].forEach(function (mealId) {
      var list = state.meals[mealId] || [];
      for (var i = 0; i < list.length; i++) {
        if (list[i].dishId === dishId) {
          list[i].priceOverride = normalized;
        }
      }
    });

    snapshotIfNonEmpty();
    syncActiveDayToHistory();
    saveState();
  }

  function addCustomDishAndSelect(mealId, dishInput) {
    var priceVal = round1(clampNum(dishInput.price, 0, 500, 0));
    var newDish = {
      id: uid('custom'),
      name: safeStr(dishInput.name, '临时加菜', 40),
      category: ['staple', 'protein', 'veg', 'drink', 'instant'].indexOf(dishInput.category) !== -1
        ? dishInput.category
        : 'veg',
      meals: ['breakfast', 'lunch', 'dinner', 'snack'],
      unit: safeStr(dishInput.unit, '1份', 30),
      kcal: Math.round(clampNum(dishInput.kcal, 0, 5000, 0)),
      protein: round1(clampNum(dishInput.protein, 0, 500, 0)),
      carbs: round1(clampNum(dishInput.carbs, 0, 500, 0)),
      fat: round1(clampNum(dishInput.fat, 0, 500, 0)),
      oily: Boolean(dishInput.oily),
      price: priceVal,
      tag: ['rec', 'warn', 'avoid', 'neutral'].indexOf(dishInput.tag) !== -1 ? dishInput.tag : 'neutral',
      note: '自定义添加',
      isCustom: true
    };
    state.customDishes.unshift(newDish);

    var targetMeal = state.meals[mealId] ? mealId : 'lunch';
    state.meals[targetMeal].push({
      id: uid('entry'),
      dishId: newDish.id,
      qty: 1,
      rinsed: false,
      priceOverride: priceVal
    });

    snapshotIfNonEmpty();
    syncActiveDayToHistory();
    saveState();
    return newDish;
  }

  function deleteCustomDish(dishId) {
    var removed = null;
    state.customDishes = state.customDishes.filter(function (d) {
      if (d.id === dishId) {
        removed = d;
        return false;
      }
      return true;
    });

    if (removed) {
      if (!Array.isArray(state.archivedCustomDishes)) state.archivedCustomDishes = [];
      var existsArchived = state.archivedCustomDishes.some(function (d) { return d.id === dishId; });
      if (!existsArchived) {
        state.archivedCustomDishes.push(removed);
      }
    }

    ['breakfast', 'lunch', 'dinner', 'snack'].forEach(function (mealId) {
      state.meals[mealId] = (state.meals[mealId] || []).filter(function (entry) {
        return entry.dishId !== dishId;
      });
    });

    syncActiveDayToHistory();
    saveState();
  }

  function clearActiveDate() {
    snapshotIfNonEmpty();
    state.meals = emptyMeals();
    if (state.history && state.history[activeDate]) {
      delete state.history[activeDate];
    }
    saveState();
  }

  function applyLastMeals() {
    if (!state.lastMeals || countMealItems(state.lastMeals) === 0) return false;
    state.meals = cloneMeals(state.lastMeals);
    lockMissingPricesOnMeals(state.meals);
    syncActiveDayToHistory();
    saveState();
    return true;
  }

  function applyMealsObject(mealsObj) {
    state.meals = cloneMeals(mealsObj);
    lockMissingPricesOnMeals(state.meals);
    snapshotIfNonEmpty();
    syncActiveDayToHistory();
    saveState();
  }

  function saveCurrentAsTemplate(name) {
    if (countMealItems(state.meals) === 0) return null;
    var tpl = {
      id: uid('tpl'),
      name: safeStr(name, '我的搭配 ' + (state.templates.length + 1), 32),
      meals: cloneMeals(state.meals)
    };
    state.templates.unshift(tpl);
    saveState();
    return tpl;
  }

  function deleteTemplate(tplId) {
    state.templates = state.templates.filter(function (t) {
      return t.id !== tplId;
    });
    saveState();
  }

  function updateProfile(patch) {
    if (!patch || typeof patch !== 'object') return;
    var merged = Object.assign({}, state.profile, patch);
    state.profile = {
      gender: merged.gender === 'female' ? 'female' : 'male',
      weight: round1(clampNum(merged.weight, 35, 180, 70)),
      goal: merged.goal === 'maintain' || merged.goal === 'bulk' ? merged.goal : 'cut',
      kcalTarget: Math.round(clampNum(merged.kcalTarget, 1000, 5000, 1750)),
      proteinTarget: Math.round(clampNum(merged.proteinTarget, 30, 300, 125)),
      dayCount: Math.round(clampNum(merged.dayCount, 1, 999, 1))
    };
    saveState();
  }

  function updateCardPrefs(patch) {
    if (!patch || typeof patch !== 'object') return;
    var merged = Object.assign({}, state.cardPrefs, patch);
    state.cardPrefs = {
      theme: merged.theme === 'oat' || merged.theme === 'ink' ? merged.theme : 'paper',
      showCost: merged.showCost !== false,
      siteUrl: safeStr(merged.siteUrl, 'ziweizhou1002.github.io/pansuan', 60)
    };
    saveState();
  }

  function countRealLoggedDays() {
    if (!state.history) return 0;
    var count = 0;
    Object.keys(state.history).forEach(function (dateKey) {
      var h = state.history[dateKey];
      if (h && !h.isDemo && h.meals && countMealItems(h.meals) > 0) {
        count += 1;
      }
    });
    return count;
  }

  function getDisplayDayCount() {
    var base = Math.round(clampNum(state.profile.dayCount, 1, 999, 1));
    return Math.max(base, countRealLoggedDays());
  }

  function getPeriodRange(mode, offset) {
    var today = new Date();
    today.setHours(0, 0, 0, 0);

    if (mode === 'month') {
      var targetMonth = new Date(today.getFullYear(), today.getMonth() + offset, 1);
      var y = targetMonth.getFullYear();
      var m = targetMonth.getMonth();
      var start = new Date(y, m, 1);
      var end = new Date(y, m + 1, 0);
      var label = y + '年' + (m + 1) + '月';
      if (offset === 0) label += '（本月）';
      else if (offset === -1) label += '（上月）';
      return {
        startKey: formatDateKey(start),
        endKey: formatDateKey(end),
        label: label,
        shortLabel: (m + 1) + '月'
      };
    }

    var dayOfWeek = today.getDay();
    var mondayOffset = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
    var monday = new Date(today);
    monday.setDate(today.getDate() + mondayOffset + offset * 7);
    var sunday = new Date(monday);
    sunday.setDate(monday.getDate() + 6);

    var startKey = formatDateKey(monday);
    var endKey = formatDateKey(sunday);
    var wLabel = formatAxisDate(startKey) + ' - ' + formatAxisDate(endKey);
    if (offset === 0) wLabel = '本周（' + wLabel + '）';
    else if (offset === -1) wLabel = '上周（' + wLabel + '）';

    return {
      startKey: startKey,
      endKey: endKey,
      label: wLabel,
      shortLabel: offset === 0 ? '本周' : (offset === -1 ? '上周' : formatAxisDate(startKey) + '周')
    };
  }

  function summarizeRange(range) {
    var days = [];
    var cursor = range.startKey;
    var guard = 0;
    var sumKcal = 0;
    var sumProt = 0;
    var sumCarbs = 0;
    var sumFat = 0;
    var sumCost = 0;
    var sumKcalSaved = 0;
    var sumFatSaved = 0;
    var sumRinseCount = 0;
    var loggedDays = 0;
    var proteinMetDays = 0;
    var dishFreq = {};
    var protTarget = Number(state.profile.proteinTarget) || 125;

    while (cursor <= range.endKey && guard < 40) {
      var hist = state.history && state.history[cursor];
      var hasData = Boolean(hist && hist.meals && countMealItems(hist.meals) > 0);
      var dayTotals = hasData ? calcTotalsForMeals(hist.meals) : null;

      if (hasData && dayTotals && dayTotals.count > 0) {
        loggedDays += 1;
        sumKcal += dayTotals.kcal;
        sumProt += dayTotals.protein;
        sumCarbs += dayTotals.carbs;
        sumFat += dayTotals.fat;
        sumCost += dayTotals.cost;
        sumKcalSaved += dayTotals.kcalSaved;
        sumFatSaved += dayTotals.fatSaved;
        sumRinseCount += dayTotals.rinseCount;
        var met = dayTotals.protein >= protTarget;
        if (met) proteinMetDays += 1;

        DATA.MEALS.forEach(function (m) {
          var mItems = dayTotals.byMeal[m.id] ? dayTotals.byMeal[m.id].items : [];
          mItems.forEach(function (item) {
            var d = item.stats.dish;
            if (!dishFreq[d.id]) {
              dishFreq[d.id] = {
                dishId: d.id,
                name: d.name,
                tag: d.tag,
                count: 0,
                totalQty: 0,
                totalCost: 0
              };
            }
            dishFreq[d.id].count += 1;
            dishFreq[d.id].totalQty = round1(dishFreq[d.id].totalQty + item.entry.qty);
            dishFreq[d.id].totalCost = round1(dishFreq[d.id].totalCost + item.stats.cost);
          });
        });

        days.push({
          dateKey: cursor,
          shortLabel: formatAxisDate(cursor),
          hasData: true,
          kcal: dayTotals.kcal,
          protein: dayTotals.protein,
          carbs: dayTotals.carbs,
          fat: dayTotals.fat,
          cost: dayTotals.cost,
          kcalSaved: dayTotals.kcalSaved,
          fatSaved: dayTotals.fatSaved,
          rinseCount: dayTotals.rinseCount,
          proteinMet: met
        });
      } else {
        days.push({
          dateKey: cursor,
          shortLabel: formatAxisDate(cursor),
          hasData: false,
          kcal: 0,
          protein: 0,
          carbs: 0,
          fat: 0,
          cost: 0,
          kcalSaved: 0,
          fatSaved: 0,
          rinseCount: 0,
          proteinMet: false
        });
      }

      cursor = shiftDateKey(cursor, 1);
      guard += 1;
    }

    var avgKcal = loggedDays > 0 ? Math.round(sumKcal / loggedDays) : 0;
    var avgProtein = loggedDays > 0 ? round1(sumProt / loggedDays) : 0;
    var avgCarbs = loggedDays > 0 ? round1(sumCarbs / loggedDays) : 0;
    var avgFat = loggedDays > 0 ? round1(sumFat / loggedDays) : 0;
    var avgCost = loggedDays > 0 ? round1(sumCost / loggedDays) : 0;

    var cCal = sumCarbs * 4;
    var pCal = sumProt * 4;
    var fCal = sumFat * 9;
    var macroTotal = cCal + pCal + fCal;
    var carbsPct = macroTotal > 0 ? Math.round((cCal / macroTotal) * 100) : 0;
    var proteinPct = macroTotal > 0 ? Math.round((pCal / macroTotal) * 100) : 0;
    var fatPct = macroTotal > 0 ? Math.max(0, 100 - carbsPct - proteinPct) : 0;

    var topDishes = Object.keys(dishFreq)
      .map(function (k) { return dishFreq[k]; })
      .sort(function (a, b) { return b.totalQty - a.totalQty || b.count - a.count || b.totalCost - a.totalCost; })
      .slice(0, 5);

    return {
      label: range.label,
      shortLabel: range.shortLabel,
      rangeText: range.startKey + ' — ' + range.endKey,
      days: days,
      loggedDays: loggedDays,
      totalDays: days.length,
      proteinMetDays: proteinMetDays,
      avgKcal: avgKcal,
      avgProtein: avgProtein,
      avgCarbs: avgCarbs,
      avgFat: avgFat,
      avgCost: avgCost,
      totalCost: round1(sumCost),
      totalKcalSaved: Math.round(sumKcalSaved),
      totalFatSaved: round1(sumFatSaved),
      totalRinseCount: sumRinseCount,
      carbsPct: carbsPct,
      proteinPct: proteinPct,
      fatPct: fatPct,
      topDishes: topDishes
    };
  }

  function calcDeltaPct(curr, prev) {
    if (!prev || prev <= 0 || curr <= 0) return null;
    return round1(((curr - prev) / prev) * 100);
  }

  function getPeriodStats(mode, offset) {
    var m = mode === 'month' ? 'month' : 'week';
    var off = Math.min(0, Number(offset) || 0);
    var currRange = getPeriodRange(m, off);
    var prevRange = getPeriodRange(m, off - 1);

    var current = summarizeRange(currRange);
    var prev = summarizeRange(prevRange);
    var comparable = current.loggedDays >= 3 && prev.loggedDays >= 2;

    return {
      mode: m,
      offset: off,
      comparable: comparable,
      current: current,
      prev: prev,
      deltaKcalPct: comparable ? calcDeltaPct(current.avgKcal, prev.avgKcal) : null,
      deltaProteinPct: comparable ? calcDeltaPct(current.avgProtein, prev.avgProtein) : null,
      deltaCostPct: comparable ? calcDeltaPct(current.avgCost, prev.avgCost) : null
    };
  }

  function seedDemoHistory() {
    var today = getTodayKey();
    if (!state.history) state.history = {};

    var demoTemplates = [
      {
        breakfast: [{ dishId: 'boiled-egg', qty: 2, rinsed: false }, { dishId: 'unsweetened-soy', qty: 1, rinsed: false }, { dishId: 'corn', qty: 1, rinsed: false }],
        lunch: [{ dishId: 'purple-rice', qty: 1, rinsed: false }, { dishId: 'chicken-breast', qty: 1, rinsed: false }, { dishId: 'stir-fried-greens', qty: 1, rinsed: true }],
        dinner: [{ dishId: 'sweet-potato', qty: 1, rinsed: false }, { dishId: 'basa-fish', qty: 1, rinsed: false }, { dishId: 'broccoli', qty: 1, rinsed: true }],
        snack: [{ dishId: 'whey-protein', qty: 1, rinsed: false }]
      },
      {
        breakfast: [{ dishId: 'whole-wheat-bread', qty: 2, rinsed: false }, { dishId: 'skim-milk', qty: 1, rinsed: false }, { dishId: 'braised-egg', qty: 1, rinsed: false }],
        lunch: [{ dishId: 'purple-rice', qty: 1, rinsed: false }, { dishId: 'poached-chicken', qty: 1, rinsed: false }, { dishId: 'broccoli', qty: 1, rinsed: true }, { dishId: 'braised-tofu', qty: 1, rinsed: false }],
        dinner: [{ dishId: 'potato', qty: 1, rinsed: false }, { dishId: 'spiced-beef', qty: 1, rinsed: false }, { dishId: 'cucumber-fungus', qty: 1, rinsed: false }],
        snack: [{ dishId: 'instant-chicken', qty: 1, rinsed: false }]
      },
      {
        breakfast: [{ dishId: 'meat-bun', qty: 1, rinsed: false }, { dishId: 'unsweetened-soy', qty: 1, rinsed: false }, { dishId: 'boiled-egg', qty: 1, rinsed: false }],
        lunch: [{ dishId: 'white-rice', qty: 1, rinsed: false }, { dishId: 'kung-pao-chicken', qty: 1, rinsed: true }, { dishId: 'tomato-egg', qty: 1, rinsed: true }],
        dinner: [{ dishId: 'corn', qty: 1, rinsed: false }, { dishId: 'steamed-fish', qty: 1, rinsed: false }, { dishId: 'spinach-carrot', qty: 1, rinsed: true }],
        snack: [{ dishId: 'whey-protein', qty: 1, rinsed: false }]
      },
      {
        breakfast: [{ dishId: 'boiled-egg', qty: 2, rinsed: false }, { dishId: 'whole-milk', qty: 1, rinsed: false }],
        lunch: [{ dishId: 'purple-rice', qty: 1, rinsed: false }, { dishId: 'chicken-breast', qty: 1, rinsed: false }, { dishId: 'basa-fish', qty: 1, rinsed: false }, { dishId: 'braised-egg', qty: 2, rinsed: false }, { dishId: 'stir-fried-greens', qty: 1, rinsed: true }],
        dinner: [{ dishId: 'sweet-potato', qty: 1, rinsed: false }, { dishId: 'boiled-shrimp', qty: 1, rinsed: false }, { dishId: 'broccoli', qty: 1, rinsed: true }],
        snack: []
      },
      {
        breakfast: [{ dishId: 'egg-pancake', qty: 1, rinsed: false }, { dishId: 'unsweetened-soy', qty: 1, rinsed: false }],
        lunch: [{ dishId: 'white-rice', qty: 1, rinsed: false }, { dishId: 'pork-pepper', qty: 1, rinsed: true }, { dishId: 'stir-fried-greens', qty: 1, rinsed: true }],
        dinner: [{ dishId: 'malatang-clear', qty: 1, rinsed: false }],
        snack: [{ dishId: 'whey-protein', qty: 1, rinsed: false }]
      },
      {
        breakfast: [{ dishId: 'steamed-egg', qty: 1, rinsed: false }, { dishId: 'corn', qty: 1, rinsed: false }, { dishId: 'skim-milk', qty: 1, rinsed: false }],
        lunch: [{ dishId: 'purple-rice', qty: 1, rinsed: false }, { dishId: 'chicken-leg-skinless', qty: 1, rinsed: false }, { dishId: 'broccoli', qty: 1, rinsed: true }, { dishId: 'braised-tofu', qty: 1, rinsed: false }],
        dinner: [{ dishId: 'potato', qty: 1, rinsed: false }, { dishId: 'spiced-beef', qty: 1, rinsed: false }, { dishId: 'cucumber-fungus', qty: 1, rinsed: false }],
        snack: [{ dishId: 'unsweetened-yogurt', qty: 1, rinsed: false }, { dishId: 'whey-protein', qty: 1, rinsed: false }]
      }
    ];

    for (var i = 1; i <= 14; i++) {
      var key = shiftDateKey(today, -i);
      if (state.history[key] && !state.history[key].isDemo) continue;
      var tpl = demoTemplates[(i - 1) % demoTemplates.length];
      state.history[key] = {
        meals: cloneMeals(tpl),
        isDemo: true
      };
    }

    syncActiveMealsFromHistory(state);
    saveState();
  }

  function clearDemoHistory() {
    if (!state.history) return;
    Object.keys(state.history).forEach(function (dateKey) {
      if (state.history[dateKey] && state.history[dateKey].isDemo) {
        delete state.history[dateKey];
      }
    });
    syncActiveMealsFromHistory(state);
    saveState();
  }

  function hasDemoHistory() {
    if (!state.history) return false;
    return Object.keys(state.history).some(function (dateKey) {
      return Boolean(state.history[dateKey] && state.history[dateKey].isDemo);
    });
  }

  function exportBackupJson() {
    return JSON.stringify(state, null, 2);
  }

  function previewBackupJson(jsonText) {
    try {
      var parsed = JSON.parse(jsonText);
      if (!parsed || typeof parsed !== 'object') {
        return { ok: false, error: '备份文件格式不正确' };
      }
      if (!parsed.profile && !parsed.history && !parsed.meals) {
        return { ok: false, error: '未在文件中找到盘算记录数据' };
      }
      var preview = migrateParsedState(parsed);
      var daysCount = Object.keys(preview.history || {}).length;
      return {
        ok: true,
        daysCount: daysCount,
        templatesCount: (preview.templates || []).length,
        customCount: (preview.customDishes || []).length
      };
    } catch (e) {
      return { ok: false, error: '无法解析 JSON 文件，请确认选择的是盘算备份' };
    }
  }

  function importBackupJson(jsonText) {
    try {
      var parsed = JSON.parse(jsonText);
      if (!parsed || typeof parsed !== 'object') {
        return { ok: false, error: '备份文件格式不正确' };
      }
      if (!parsed.profile && !parsed.history && !parsed.meals) {
        return { ok: false, error: '未在文件中找到盘算记录数据' };
      }
      previousStateBackup = JSON.stringify(state);
      state = migrateParsedState(parsed);
      saveState();
      return { ok: true };
    } catch (e) {
      return { ok: false, error: '无法解析 JSON 文件，请确认选择的是盘算备份' };
    }
  }

  function canUndoImport() {
    return Boolean(previousStateBackup);
  }

  function undoLastImport() {
    if (!previousStateBackup) return false;
    try {
      var parsed = JSON.parse(previousStateBackup);
      state = migrateParsedState(parsed);
      previousStateBackup = null;
      saveState();
      return true;
    } catch (e) {
      return false;
    }
  }

  global.PANSUAN_STORE = {
    getState: function () { return state; },
    getStorageError: function () { return storageError; },
    getTodayKey: getTodayKey,
    shiftDateKey: shiftDateKey,
    formatShortDate: formatShortDate,
    getActiveDate: getActiveDate,
    setActiveDate: setActiveDate,
    getDisplayDayCount: getDisplayDayCount,
    formatScaledUnit: formatScaledUnit,
    getAllDishes: getAllDishes,
    getDishById: getDishById,
    getDishPrice: getDishPrice,
    findMealEntry: findMealEntry,
    calcRecommendedTargets: calcRecommendedTargets,
    calcEntryStats: calcEntryStats,
    calcTotalsForMeals: calcTotalsForMeals,
    calcTotals: calcTotals,
    getProteinAdvice: getProteinAdvice,
    hasLastMeals: function () {
      return Boolean(state.lastMeals && countMealItems(state.lastMeals) > 0);
    },
    stepDishQty: stepDishQty,
    setEntryQty: setEntryQty,
    toggleEntryRinse: toggleEntryRinse,
    setDishPrice: setDishPrice,
    addCustomDishAndSelect: addCustomDishAndSelect,
    deleteCustomDish: deleteCustomDish,
    clearActiveDate: clearActiveDate,
    clearToday: clearActiveDate,
    applyLastMeals: applyLastMeals,
    applyMealsObject: applyMealsObject,
    saveCurrentAsTemplate: saveCurrentAsTemplate,
    deleteTemplate: deleteTemplate,
    updateProfile: updateProfile,
    updateCardPrefs: updateCardPrefs,
    getPeriodStats: getPeriodStats,
    seedDemoHistory: seedDemoHistory,
    clearDemoHistory: clearDemoHistory,
    hasDemoHistory: hasDemoHistory,
    exportBackupJson: exportBackupJson,
    previewBackupJson: previewBackupJson,
    importBackupJson: importBackupJson,
    canUndoImport: canUndoImport,
    undoLastImport: undoLastImport
  };
})(window);
