// China (36 tiles) & Vietnam (40 tiles) Maps + 2.5D Isometric Board Geometry

export const REGIONS = {
  cn: {
    east:      { zh: "江浙沪",     vi: "Hoa Đông",    color: "#00897b" },
    jiangnan:  { zh: "诗画东南",   vi: "Đông Nam",    color: "#d81b60" },
    north:     { zh: "北国古都",   vi: "Hoa Bắc",     color: "#e53935" },
    silk:      { zh: "大美西北",   vi: "Tây Bắc",     color: "#d84315" },
    southwest: { zh: "巴蜀彩云",   vi: "Tây Nam",     color: "#8e24aa" },
    central:   { zh: "楚湘山水",   vi: "Hoa Trung",   color: "#43a047" },
    sea:       { zh: "碧海蓝天",   vi: "Biển Xanh",   color: "#039be5" },
    south:     { zh: "粤港澳湾区", vi: "Vịnh Lớn",    color: "#fb8c00" },
  },
  vn: {
    redriver:  { zh: "红河明珠",   vi: "Đồng Bằng",   color: "#00897b" },
    kinhbac:   { zh: "京北古韵",   vi: "Kinh Bắc",    color: "#26a69a" },
    northvn:   { zh: "越北山海",   vi: "Bắc Bộ",      color: "#e53935" },
    highland:  { zh: "西北秘境",   vi: "Tây Bắc",     color: "#d84315" },
    central1:  { zh: "中部古都",   vi: "Miền Trung",  color: "#8e24aa" },
    central2:  { zh: "灯笼花城",   vi: "Duyên Hải",   color: "#d81b60" },
    beach:     { zh: "阳光海岸",   vi: "Biển Nắng",   color: "#039be5" },
    southeast: { zh: "海风南粤",   vi: "Đông Nam",    color: "#00acc1" },
    southvn:   { zh: "南国明珠",   vi: "Nam Bộ",      color: "#fb8c00" },
  },
};

export function buildIsoBoardGeometry(sideCount, cfg = {}) {
  const cx = cfg.cx ?? 0.50;
  const cy = cfg.cy ?? 0.505;
  const rx = cfg.rx ?? 0.468;
  const ry = cfg.ry ?? 0.285;
  const c = cfg.cornerRatio ?? 1.56;
  const S = 2 * c + sideCount;

  const toXY = (u, v) => ({
    x: cx + (v - u) * (rx / S),
    y: cy + ry - (u + v) * (ry / S),
  });

  const makeTile = (u0, u1, v0, v1, tilt, innerEdge) => {
    const pts = [toXY(u0, v0), toXY(u1, v0), toXY(u1, v1), toXY(u0, v1)];
    const center = toXY((u0 + u1) / 2, (v0 + v1) / 2);
    let strip = null;
    let bodyPts = pts;
    let labelCenter = center;
    let buildAnchor = center;
    const frac = 0.22;
    if (innerEdge === "v1") {
      const sv0 = v1 - (v1 - v0) * frac;
      strip = [toXY(u0, sv0), toXY(u1, sv0), toXY(u1, v1), toXY(u0, v1)];
      bodyPts = [toXY(u0, v0), toXY(u1, v0), toXY(u1, sv0), toXY(u0, sv0)];
      labelCenter = toXY((u0 + u1) / 2, (v0 + sv0) / 2);
      buildAnchor = toXY((u0 + u1) / 2, (sv0 + v1) / 2);
    } else if (innerEdge === "u0") {
      const su1 = u0 + (u1 - u0) * frac;
      strip = [toXY(u0, v0), toXY(su1, v0), toXY(su1, v1), toXY(u0, v1)];
      bodyPts = [toXY(su1, v0), toXY(u1, v0), toXY(u1, v1), toXY(su1, v1)];
      labelCenter = toXY((su1 + u1) / 2, (v0 + v1) / 2);
      buildAnchor = toXY((u0 + su1) / 2, (v0 + v1) / 2);
    } else if (innerEdge === "v0") {
      const sv1 = v0 + (v1 - v0) * frac;
      strip = [toXY(u0, v0), toXY(u1, v0), toXY(u1, sv1), toXY(u0, sv1)];
      bodyPts = [toXY(u0, sv1), toXY(u1, sv1), toXY(u1, v1), toXY(u0, v1)];
      labelCenter = toXY((u0 + u1) / 2, (sv1 + v1) / 2);
      buildAnchor = toXY((u0 + u1) / 2, (v0 + sv1) / 2);
    } else if (innerEdge === "u1") {
      const su0 = u1 - (u1 - u0) * frac;
      strip = [toXY(su0, v0), toXY(u1, v0), toXY(u1, v1), toXY(su0, v1)];
      bodyPts = [toXY(u0, v0), toXY(su0, v0), toXY(su0, v1), toXY(u0, v1)];
      labelCenter = toXY((u0 + su0) / 2, (v0 + v1) / 2);
      buildAnchor = toXY((su0 + u1) / 2, (v0 + v1) / 2);
    }
    return {
      x: center.x,
      y: center.y,
      labelX: labelCenter.x,
      labelY: labelCenter.y,
      buildX: buildAnchor.x,
      buildY: buildAnchor.y,
      tilt,
      pts,
      bodyPts,
      strip,
      isCorner: !innerEdge,
    };
  };

  const coords = [];
  coords.push(makeTile(0, c, 0, c, 0, null));
  for (let i = 0; i < sideCount; i++) coords.push(makeTile(c + i, c + i + 1, 0, c, 1, "v1"));
  coords.push(makeTile(S - c, S, 0, c, 0, null));
  for (let i = 0; i < sideCount; i++) coords.push(makeTile(S - c, S, c + i, c + i + 1, -1, "u0"));
  coords.push(makeTile(S - c, S, S - c, S, 0, null));
  for (let i = 0; i < sideCount; i++) coords.push(makeTile(S - c - i - 1, S - c - i, S - c, S, 1, "v0"));
  coords.push(makeTile(0, c, S - c, S, 0, null));
  for (let i = 0; i < sideCount; i++) coords.push(makeTile(0, c, S - c - i - 1, S - c - i, -1, "u1"));

  const outerDiamond = [toXY(0, 0), toXY(S, 0), toXY(S, S), toXY(0, S)];
  const innerDiamond = [toXY(c, c), toXY(S - c, c), toXY(S - c, S - c), toXY(c, S - c)];
  return { coords, outerDiamond, innerDiamond };
}

const CN_GEO = buildIsoBoardGeometry(8, { cx: 0.50, cy: 0.495, rx: 0.372, ry: 0.170, cornerRatio: 1.56 });
const VN_GEO = buildIsoBoardGeometry(9, { cx: 0.50, cy: 0.495, rx: 0.372, ry: 0.170, cornerRatio: 1.66 });

export const MAPS = {
  cn: {
    nameZh: "中国锦绣大地图 (36格)",
    nameVi: "Bản đồ Trung Quốc (36 ô)",
    edgeAngle: Math.atan2(0.170 * 1920, 0.372 * 1080),
    coords: CN_GEO.coords,
    outerDiamond: CN_GEO.outerDiamond,
    innerDiamond: CN_GEO.innerDiamond,
    tiles: [
      { type: "start",  zh: "起点",     vi: "Bắt đầu",        shortVi: "Bắt đầu",     icon: "🚩" },
      { type: "city",   zh: "南京",     vi: "Nam Kinh",       shortVi: "Nam Kinh",    price: 1000, icon: "🏯", region: "east" },
      { type: "city",   zh: "苏州",     vi: "Tô Châu",        shortVi: "Tô Châu",     price: 1100, icon: "🏞️", region: "east" },
      { type: "chance", zh: "机会",     vi: "Cơ hội",         shortVi: "Cơ hội",      icon: "💌" },
      { type: "city",   zh: "上海",     vi: "Thượng Hải",     shortVi: "Th. Hải",     price: 1800, icon: "🏙️", region: "east" },
      { type: "city",   zh: "杭州",     vi: "Hàng Châu",      shortVi: "Hàng Châu",   price: 1600, icon: "🪷", region: "jiangnan" },
      { type: "shop",   zh: "道具铺",   vi: "Tiệm Thẻ",       shortVi: "Tiệm Thẻ",    icon: "🛍️" },
      { type: "city",   zh: "厦门",     vi: "Hạ Môn",         shortVi: "Hạ Môn",      price: 1500, icon: "🌊", region: "jiangnan" },
      { type: "city",   zh: "台北",     vi: "Đài Bắc",        shortVi: "Đài Bắc",     price: 1800, icon: "🧋", region: "jiangnan" },
      { type: "jail",   zh: "小黑屋",   vi: "Nhà tù",         shortVi: "Nhà tù",      icon: "🔒" },
      { type: "city",   zh: "北京",     vi: "Bắc Kinh",       shortVi: "Bắc Kinh",    price: 2000, icon: "🏛️", region: "north" },
      { type: "city",   zh: "天津",     vi: "Thiên Tân",      shortVi: "Th. Tân",     price: 1300, icon: "🥟", region: "north" },
      { type: "fate",   zh: "命运转盘", vi: "Vòng quay",      shortVi: "Vòng quay",   icon: "🎡" },
      { type: "city",   zh: "哈尔滨",   vi: "Cáp Nhĩ Tân",    shortVi: "Cáp Nhĩ Tân", price: 1400, icon: "❄️", region: "north" },
      { type: "city",   zh: "西安",     vi: "Tây An",         shortVi: "Tây An",      price: 1400, icon: "🧱", region: "silk" },
      { type: "chance", zh: "机会",     vi: "Cơ hội",         shortVi: "Cơ hội",      icon: "💌" },
      { type: "city",   zh: "敦煌",     vi: "Đôn Hoàng",      shortVi: "Đôn Hoàng",   price: 1500, icon: "🐪", region: "silk" },
      { type: "city",   zh: "拉萨",     vi: "Lhasa",          shortVi: "Lhasa",       price: 1700, icon: "🏔️", region: "silk" },
      { type: "park",   zh: "温泉驿站", vi: "Suối nước nóng", shortVi: "Suối Nóng",   icon: "♨️" },
      { type: "city",   zh: "成都",     vi: "Thành Đô",       shortVi: "Thành Đô",    price: 1500, icon: "🐼", region: "southwest" },
      { type: "city",   zh: "重庆",     vi: "Trùng Khánh",    shortVi: "Tr. Khánh",   price: 1500, icon: "🍲", region: "southwest" },
      { type: "shop",   zh: "道具铺",   vi: "Tiệm Thẻ",       shortVi: "Tiệm Thẻ",    icon: "🛍️" },
      { type: "city",   zh: "大理",     vi: "Đại Lý",         shortVi: "Đại Lý",      price: 1300, icon: "🌸", region: "southwest" },
      { type: "city",   zh: "武汉",     vi: "Vũ Hán",         shortVi: "Vũ Hán",      price: 1300, icon: "🌉", region: "central" },
      { type: "fate",   zh: "命运转盘", vi: "Vòng quay",      shortVi: "Vòng quay",   icon: "🎡" },
      { type: "city",   zh: "长沙",     vi: "Trường Sa",      shortVi: "Trường Sa",   price: 1300, icon: "🌶️", region: "central" },
      { type: "city",   zh: "桂林",     vi: "Quế Lâm",        shortVi: "Quế Lâm",     price: 1400, icon: "⛰️", region: "central" },
      { type: "flight", zh: "爱情航班", vi: "Chuyến bay",     shortVi: "Chuyến bay",  icon: "✈️" },
      { type: "city",   zh: "青岛",     vi: "Thanh Đảo",      shortVi: "Th. Đảo",     price: 1400, icon: "⛵", region: "sea" },
      { type: "city",   zh: "大连",     vi: "Đại Liên",       shortVi: "Đại Liên",    price: 1300, icon: "🐬", region: "sea" },
      { type: "chance", zh: "机会",     vi: "Cơ hội",         shortVi: "Cơ hội",      icon: "💌" },
      { type: "city",   zh: "三亚",     vi: "Tam Á",          shortVi: "Tam Á",       price: 1700, icon: "🌴", region: "sea" },
      { type: "city",   zh: "广州",     vi: "Quảng Châu",     shortVi: "Q. Châu",     price: 1700, icon: "🥟", region: "south" },
      { type: "fate",   zh: "命运转盘", vi: "Vòng quay",      shortVi: "Vòng quay",   icon: "🎡" },
      { type: "city",   zh: "深圳",     vi: "Thâm Quyến",     shortVi: "Th. Quyến",   price: 1900, icon: "🚀", region: "south" },
      { type: "city",   zh: "香港",     vi: "Hồng Kông",      shortVi: "Hồng Kông",   price: 2200, icon: "✨", region: "south" },
    ],
  },
  vn: {
    nameZh: "越南风情大地图 (40格)",
    nameVi: "Bản đồ Việt Nam (40 ô)",
    edgeAngle: Math.atan2(0.170 * 1920, 0.372 * 1080),
    coords: VN_GEO.coords,
    outerDiamond: VN_GEO.outerDiamond,
    innerDiamond: VN_GEO.innerDiamond,
    tiles: [
      { type: "start",  zh: "起点",     vi: "Bắt đầu",        shortVi: "Bắt đầu",     icon: "🚩" },
      { type: "city",   zh: "海阳",     vi: "Hải Dương",      shortVi: "Hải Dương",   price: 1000, icon: "🌿", region: "redriver" },
      { type: "city",   zh: "海防",     vi: "Hải Phòng",      shortVi: "Hải Phòng",   price: 1100, icon: "⚓", region: "redriver" },
      { type: "chance", zh: "机会",     vi: "Cơ hội",         shortVi: "Cơ hội",      icon: "💌" },
      { type: "city",   zh: "宁平",     vi: "Ninh Bình",      shortVi: "Ninh Bình",   price: 1200, icon: "🚣", region: "redriver" },
      { type: "city",   zh: "北宁",     vi: "Bắc Ninh",       shortVi: "Bắc Ninh",    price: 1100, icon: "🎶", region: "kinhbac" },
      { type: "city",   zh: "东潮",     vi: "Đông Triều",     shortVi: "Đông Triều",  price: 1100, icon: "🏮", region: "kinhbac" },
      { type: "shop",   zh: "道具铺",   vi: "Tiệm Thẻ",       shortVi: "Tiệm Thẻ",    icon: "🛍️" },
      { type: "city",   zh: "广宁",     vi: "Quảng Ninh",     shortVi: "Q. Ninh",     price: 1400, icon: "🌄", region: "kinhbac" },
      { type: "city",   zh: "下龙湾",   vi: "Vịnh Hạ Long",   shortVi: "Hạ Long",     price: 1800, icon: "⛵", region: "northvn" },
      { type: "jail",   zh: "小黑屋",   vi: "Nhà tù",         shortVi: "Nhà tù",      icon: "🔒" },
      { type: "city",   zh: "河内",     vi: "Hà Nội",         shortVi: "Hà Nội",      price: 2000, icon: "🐢", region: "northvn" },
      { type: "city",   zh: "沙坝",     vi: "Sa Pa",          shortVi: "Sa Pa",       price: 1500, icon: "⛰️", region: "northvn" },
      { type: "fate",   zh: "命运转盘", vi: "Vòng quay",      shortVi: "Vòng quay",   icon: "🎡" },
      { type: "city",   zh: "高平",     vi: "Cao Bằng",       shortVi: "Cao Bằng",    price: 1200, icon: "💦", region: "highland" },
      { type: "city",   zh: "河江",     vi: "Hà Giang",       shortVi: "Hà Giang",    price: 1300, icon: "🌼", region: "highland" },
      { type: "city",   zh: "吉婆岛",   vi: "Cát Bà",         shortVi: "Cát Bà",      price: 1500, icon: "🏝️", region: "highland" },
      { type: "chance", zh: "机会",     vi: "Cơ hội",         shortVi: "Cơ hội",      icon: "💌" },
      { type: "city",   zh: "峰牙",     vi: "Phong Nha",      shortVi: "Phong Nha",   price: 1300, icon: "🕳️", region: "central1" },
      { type: "city",   zh: "顺化",     vi: "Huế",            shortVi: "Huế",         price: 1400, icon: "👑", region: "central1" },
      { type: "park",   zh: "冰咖啡馆", vi: "Cà Phê Sữa Đá",  shortVi: "Cà Phê",      icon: "☕" },
      { type: "city",   zh: "岘港",     vi: "Đà Nẵng",        shortVi: "Đà Nẵng",     price: 1700, icon: "🌉", region: "central1" },
      { type: "city",   zh: "会安",     vi: "Hội An",         shortVi: "Hội An",      price: 1600, icon: "🏮", region: "central2" },
      { type: "shop",   zh: "道具铺",   vi: "Tiệm Thẻ",       shortVi: "Tiệm Thẻ",    icon: "🛍️" },
      { type: "city",   zh: "美山",     vi: "Mỹ Sơn",         shortVi: "Mỹ Sơn",      price: 1300, icon: "🛕", region: "central2" },
      { type: "city",   zh: "大叻",     vi: "Đà Lạt",         shortVi: "Đà Lạt",      price: 1500, icon: "🌸", region: "central2" },
      { type: "city",   zh: "归仁",     vi: "Quy Nhơn",       shortVi: "Quy Nhơn",    price: 1300, icon: "🌅", region: "beach" },
      { type: "fate",   zh: "命运转盘", vi: "Vòng quay",      shortVi: "Vòng quay",   icon: "🎡" },
      { type: "city",   zh: "芽庄",     vi: "Nha Trang",      shortVi: "Nha Trang",   price: 1600, icon: "🏖️", region: "beach" },
      { type: "city",   zh: "美奈",     vi: "Mũi Né",         shortVi: "Mũi Né",      price: 1400, icon: "🏜️", region: "beach" },
      { type: "flight", zh: "爱情航班", vi: "Chuyến bay",     shortVi: "Chuyến bay",  icon: "✈️" },
      { type: "city",   zh: "藩切",     vi: "Phan Thiết",     shortVi: "Phan Thiết",  price: 1300, icon: "🌊", region: "beach" },
      { type: "city",   zh: "邦美蜀",   vi: "Buôn Ma Thuột",  shortVi: "B.M.Thuột",   price: 1300, icon: "☕", region: "southeast" },
      { type: "chance", zh: "机会",     vi: "Cơ hội",         shortVi: "Cơ hội",      icon: "💌" },
      { type: "city",   zh: "头顿",     vi: "Vũng Tàu",       shortVi: "Vũng Tàu",    price: 1500, icon: "⛱️", region: "southeast" },
      { type: "city",   zh: "昆仑岛",   vi: "Côn Đảo",        shortVi: "Côn Đảo",     price: 1700, icon: "🐢", region: "southeast" },
      { type: "city",   zh: "芹苴",     vi: "Cần Thơ",        shortVi: "Cần Thơ",     price: 1400, icon: "🛶", region: "southvn" },
      { type: "fate",   zh: "命运转盘", vi: "Vòng quay",      shortVi: "Vòng quay",   icon: "🎡" },
      { type: "city",   zh: "富国岛",   vi: "Phú Quốc",       shortVi: "Phú Quốc",    price: 1900, icon: "🏝️", region: "southvn" },
      { type: "city",   zh: "胡志明",   vi: "TP. Hồ Chí Minh",shortVi: "Sài Gòn",     price: 2200, icon: "🌆", region: "southvn" },
    ],
  },
};
