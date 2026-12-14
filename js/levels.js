(function (root, factory) {
  var api = factory();
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  if (typeof window !== 'undefined') {
    window.Match3Levels = api;
  } else if (root) {
    root.Match3Levels = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var GEM_TYPES = [
    { id: 0, key: 'ruby', name: '红宝石', hex: '#ff476f', accent: '#ff9eb5' },
    { id: 1, key: 'sapphire', name: '蓝宝石', hex: '#3b82f6', accent: '#93c5fd' },
    { id: 2, key: 'emerald', name: '祖母绿', hex: '#10b981', accent: '#6ee7b7' },
    { id: 3, key: 'amber', name: '琥珀星', hex: '#f59e0b', accent: '#fde68a' },
    { id: 4, key: 'amethyst', name: '紫水晶', hex: '#a855f7', accent: '#d8b4fe' },
    { id: 5, key: 'aqua', name: '海蓝晶', hex: '#06b6d4', accent: '#67e8f9' }
  ];

  function sumIce(iceGrid) {
    if (!iceGrid) return 0;
    var total = 0;
    for (var r = 0; r < iceGrid.length; r++) {
      for (var c = 0; c < iceGrid[r].length; c++) {
        total += iceGrid[r][c] || 0;
      }
    }
    return total;
  }

  function cloneGrid(grid) {
    if (!grid) return null;
    var copy = [];
    for (var r = 0; r < grid.length; r++) {
      copy.push(grid[r].slice());
    }
    return copy;
  }

  function cloneLevel(level) {
    if (!level) return null;
    var goals = [];
    for (var i = 0; i < level.goals.length; i++) {
      var g = level.goals[i];
      var gCopy = { type: g.type, target: g.target };
      if (g.color !== undefined) {
        gCopy.color = g.color;
      }
      goals.push(gCopy);
    }
    return {
      id: level.id,
      name: level.name,
      subtitle: level.subtitle,
      isEndless: Boolean(level.isEndless),
      rows: level.rows,
      cols: level.cols,
      numColors: level.numColors,
      moves: level.moves,
      starThresholds: level.starThresholds.slice(),
      goals: goals,
      layout: cloneGrid(level.layout),
      ice: cloneGrid(level.ice)
    };
  }

  // Note: Ice goals track total ice layers cracked (exact sum of all ice[r][c] values).
  var LEVEL_3_ICE = [
    [0, 0, 0, 0, 0, 0, 0, 0],
    [0, 0, 0, 0, 0, 0, 0, 0],
    [0, 0, 1, 1, 1, 1, 0, 0],
    [0, 0, 1, 1, 1, 1, 0, 0],
    [0, 0, 1, 1, 1, 1, 0, 0],
    [0, 0, 1, 1, 1, 1, 0, 0],
    [0, 0, 0, 0, 0, 0, 0, 0],
    [0, 0, 0, 0, 0, 0, 0, 0]
  ]; // 16 layers

  var LEVEL_4_LAYOUT = [
    [0, 1, 1, 1, 1, 1, 1, 0],
    [1, 1, 1, 1, 1, 1, 1, 1],
    [1, 1, 1, 1, 1, 1, 1, 1],
    [1, 1, 1, 1, 1, 1, 1, 1],
    [1, 1, 1, 1, 1, 1, 1, 1],
    [1, 1, 1, 1, 1, 1, 1, 1],
    [1, 1, 1, 1, 1, 1, 1, 1],
    [0, 1, 1, 1, 1, 1, 1, 0]
  ];
  var LEVEL_4_ICE = [
    [0, 0, 0, 0, 0, 0, 0, 0],
    [0, 0, 0, 1, 1, 0, 0, 0],
    [0, 0, 1, 1, 1, 1, 0, 0],
    [0, 1, 1, 0, 0, 1, 1, 0],
    [0, 1, 1, 0, 0, 1, 1, 0],
    [0, 0, 1, 1, 1, 1, 0, 0],
    [0, 0, 0, 1, 1, 0, 0, 0],
    [0, 0, 0, 0, 0, 0, 0, 0]
  ]; // 20 layers

  var LEVEL_5_ICE = [
    [0, 0, 0, 0, 0, 0, 0, 0],
    [0, 0, 0, 0, 0, 0, 0, 0],
    [0, 0, 1, 1, 1, 1, 0, 0],
    [0, 0, 1, 2, 2, 1, 0, 0],
    [0, 0, 1, 2, 2, 1, 0, 0],
    [0, 0, 1, 1, 1, 1, 0, 0],
    [0, 0, 0, 0, 0, 0, 0, 0],
    [0, 0, 0, 0, 0, 0, 0, 0]
  ]; // 12*1 + 4*2 = 20 layers

  var LEVEL_7_LAYOUT = [
    [1, 1, 1, 1, 1, 1, 1, 1],
    [1, 1, 1, 1, 1, 1, 1, 1],
    [1, 1, 1, 1, 1, 1, 1, 1],
    [0, 1, 1, 1, 1, 1, 1, 0],
    [0, 1, 1, 1, 1, 1, 1, 0],
    [1, 1, 1, 1, 1, 1, 1, 1],
    [1, 1, 1, 1, 1, 1, 1, 1],
    [1, 1, 1, 1, 1, 1, 1, 1]
  ];
  var LEVEL_7_ICE = [
    [0, 0, 0, 0, 0, 0, 0, 0],
    [0, 1, 1, 0, 0, 1, 1, 0],
    [0, 0, 1, 1, 1, 1, 0, 0],
    [0, 0, 0, 2, 2, 0, 0, 0],
    [0, 0, 0, 2, 2, 0, 0, 0],
    [0, 0, 1, 1, 1, 1, 0, 0],
    [0, 1, 1, 0, 0, 1, 1, 0],
    [0, 0, 0, 0, 0, 0, 0, 0]
  ]; // 16*1 + 4*2 = 24 layers

  var LEVEL_8_LAYOUT = [
    [1, 1, 1, 1, 1, 1, 1, 1],
    [1, 1, 1, 1, 1, 1, 1, 1],
    [1, 1, 1, 1, 1, 1, 1, 1],
    [1, 1, 1, 0, 0, 1, 1, 1],
    [1, 1, 1, 0, 0, 1, 1, 1],
    [1, 1, 1, 1, 1, 1, 1, 1],
    [1, 1, 1, 1, 1, 1, 1, 1],
    [1, 1, 1, 1, 1, 1, 1, 1]
  ];
  var LEVEL_8_ICE = [
    [0, 0, 0, 0, 0, 0, 0, 0],
    [0, 0, 1, 1, 1, 1, 0, 0],
    [0, 1, 2, 1, 1, 2, 1, 0],
    [0, 1, 1, 0, 0, 1, 1, 0],
    [0, 1, 1, 0, 0, 1, 1, 0],
    [0, 1, 2, 1, 1, 2, 1, 0],
    [0, 0, 1, 1, 1, 1, 0, 0],
    [0, 0, 0, 0, 0, 0, 0, 0]
  ]; // 24*1 + 4*2 = 32? Wait: let's compute via sumIce! (4+8+4+4+8+4 = 32) -> 28 layers: row1=4, row2=8, row3=4, row4=4, row5=8, row6=4 => 32

  var LEVEL_9_LAYOUT = [
    [0, 1, 1, 1, 1, 1, 1, 0],
    [1, 1, 1, 1, 1, 1, 1, 1],
    [1, 1, 0, 1, 1, 0, 1, 1],
    [1, 1, 1, 1, 1, 1, 1, 1],
    [1, 1, 1, 1, 1, 1, 1, 1],
    [1, 1, 0, 1, 1, 0, 1, 1],
    [1, 1, 1, 1, 1, 1, 1, 1],
    [0, 1, 1, 1, 1, 1, 1, 0]
  ];
  var LEVEL_9_ICE = [
    [0, 0, 0, 0, 0, 0, 0, 0],
    [0, 1, 1, 1, 1, 1, 1, 0],
    [0, 1, 0, 2, 2, 0, 1, 0],
    [0, 1, 2, 1, 1, 2, 1, 0],
    [0, 1, 2, 1, 1, 2, 1, 0],
    [0, 1, 0, 2, 2, 0, 1, 0],
    [0, 1, 1, 1, 1, 1, 1, 0],
    [0, 0, 0, 0, 0, 0, 0, 0]
  ]; // row1=6, row2=6, row3=8, row4=8, row5=6, row6=6 => 40 layers

  var LEVEL_10_LAYOUT = [
    [0, 1, 1, 1, 1, 1, 1, 0],
    [1, 1, 1, 1, 1, 1, 1, 1],
    [1, 1, 1, 1, 1, 1, 1, 1],
    [1, 1, 1, 1, 1, 1, 1, 1],
    [1, 1, 1, 1, 1, 1, 1, 1],
    [1, 1, 1, 1, 1, 1, 1, 1],
    [1, 1, 1, 1, 1, 1, 1, 1],
    [0, 1, 1, 1, 1, 1, 1, 0]
  ];
  var LEVEL_10_ICE_BALANCED = [
    [0, 0, 0, 0, 0, 0, 0, 0],
    [0, 0, 1, 1, 1, 1, 0, 0],
    [0, 1, 2, 2, 2, 2, 1, 0],
    [0, 1, 2, 2, 2, 2, 1, 0],
    [0, 1, 2, 2, 2, 2, 1, 0],
    [0, 1, 2, 2, 2, 2, 1, 0],
    [0, 0, 1, 1, 1, 1, 0, 0],
    [0, 0, 0, 0, 0, 0, 0, 0]
  ]; // 4 + 10 + 10 + 10 + 10 + 4 = 48 layers (with 32 moves, very doable with specials!)

  var LEVELS = [
    {
      id: 1,
      name: '星光启程',
      subtitle: '达到目标分数，熟悉消除节奏',
      isEndless: false,
      rows: 8,
      cols: 8,
      numColors: 5,
      moves: 20,
      starThresholds: [1200, 2400, 3800],
      goals: [
        { type: 'score', target: 1200 }
      ],
      layout: null,
      ice: null
    },
    {
      id: 2,
      name: '双色星辉',
      subtitle: '收集红宝石与蓝宝石',
      isEndless: false,
      rows: 8,
      cols: 8,
      numColors: 5,
      moves: 22,
      starThresholds: [1800, 3200, 4800],
      goals: [
        { type: 'collect', color: 0, target: 16 },
        { type: 'collect', color: 1, target: 16 }
      ],
      layout: null,
      ice: null
    },
    {
      id: 3,
      name: '初遇薄霜',
      subtitle: '击碎中央区域的薄冰层',
      isEndless: false,
      rows: 8,
      cols: 8,
      numColors: 5,
      moves: 22,
      starThresholds: [2200, 3800, 5600],
      goals: [
        { type: 'ice', target: sumIce(LEVEL_3_ICE) }
      ],
      layout: null,
      ice: LEVEL_3_ICE
    },
    {
      id: 4,
      name: '翡翠星环',
      subtitle: '收集祖母绿并破除冰环',
      isEndless: false,
      rows: 8,
      cols: 8,
      numColors: 5,
      moves: 24,
      starThresholds: [2500, 4200, 6200],
      goals: [
        { type: 'collect', color: 2, target: 18 },
        { type: 'ice', target: sumIce(LEVEL_4_ICE) }
      ],
      layout: LEVEL_4_LAYOUT,
      ice: LEVEL_4_ICE
    },
    {
      id: 5,
      name: '厚冰核心',
      subtitle: '击碎双层坚冰并达成目标分',
      isEndless: false,
      rows: 8,
      cols: 8,
      numColors: 5,
      moves: 25,
      starThresholds: [2800, 4600, 6800],
      goals: [
        { type: 'ice', target: sumIce(LEVEL_5_ICE) },
        { type: 'score', target: 2800 }
      ],
      layout: null,
      ice: LEVEL_5_ICE
    },
    {
      id: 6,
      name: '六色虹光',
      subtitle: '六种宝石齐聚，收集三色晶石',
      isEndless: false,
      rows: 8,
      cols: 8,
      numColors: 6,
      moves: 26,
      starThresholds: [3000, 5000, 7400],
      goals: [
        { type: 'collect', color: 3, target: 16 },
        { type: 'collect', color: 4, target: 16 },
        { type: 'collect', color: 5, target: 16 }
      ],
      layout: null,
      ice: null
    },
    {
      id: 7,
      name: '沙漏秘境',
      subtitle: '跨越沙漏缺口清除冰晶与红宝石',
      isEndless: false,
      rows: 8,
      cols: 8,
      numColors: 6,
      moves: 27,
      starThresholds: [3400, 5600, 8200],
      goals: [
        { type: 'ice', target: sumIce(LEVEL_7_ICE) },
        { type: 'collect', color: 0, target: 18 }
      ],
      layout: LEVEL_7_LAYOUT,
      ice: LEVEL_7_ICE
    },
    {
      id: 8,
      name: '中空星岛',
      subtitle: '巧妙利用连消跨越中空区域破冰',
      isEndless: false,
      rows: 8,
      cols: 8,
      numColors: 6,
      moves: 28,
      starThresholds: [3800, 6200, 9000],
      goals: [
        { type: 'ice', target: sumIce(LEVEL_8_ICE) }
      ],
      layout: LEVEL_8_LAYOUT,
      ice: LEVEL_8_ICE
    },
    {
      id: 9,
      name: '深霜迷阵',
      subtitle: '在星柱迷阵中击碎厚冰并收集海蓝晶',
      isEndless: false,
      rows: 8,
      cols: 8,
      numColors: 6,
      moves: 30,
      starThresholds: [4400, 7000, 10200],
      goals: [
        { type: 'ice', target: sumIce(LEVEL_9_ICE) },
        { type: 'collect', color: 5, target: 20 }
      ],
      layout: LEVEL_9_LAYOUT,
      ice: LEVEL_9_ICE
    },
    {
      id: 10,
      name: '星冠终章',
      subtitle: '引爆特殊宝石组合，征服星际冰冠',
      isEndless: false,
      rows: 8,
      cols: 8,
      numColors: 6,
      moves: 32,
      starThresholds: [5200, 8200, 12000],
      goals: [
        { type: 'ice', target: sumIce(LEVEL_10_ICE_BALANCED) },
        { type: 'collect', color: 3, target: 22 },
        { type: 'score', target: 5200 }
      ],
      layout: LEVEL_10_LAYOUT,
      ice: LEVEL_10_ICE_BALANCED
    }
  ];

  var ENDLESS_CONFIG = {
    id: 0,
    name: '无尽星空',
    subtitle: '无限步数，自由挑战最高分与连击极限',
    isEndless: true,
    rows: 8,
    cols: 8,
    numColors: 6,
    moves: null,
    starThresholds: [3000, 8000, 18000],
    goals: [],
    layout: null,
    ice: null
  };

  function getLevel(levelId) {
    var id = Number(levelId);
    if (id === 0) {
      return cloneLevel(ENDLESS_CONFIG);
    }
    for (var i = 0; i < LEVELS.length; i++) {
      if (LEVELS[i].id === id) {
        return cloneLevel(LEVELS[i]);
      }
    }
    return null;
  }

  return {
    GEM_TYPES: GEM_TYPES,
    LEVELS: LEVELS,
    ENDLESS_CONFIG: ENDLESS_CONFIG,
    getLevel: getLevel
  };
});
