// Adapted from the participation prototype (outputs/participation/core.js).
function parseCSV(s) {
  s = s.replace(/^\uFEFF/, '');
  let rows = [],
    row = [],
    cell = '',
    quoted = false,
    after = false;
  for (let i = 0; i < s.length; i++) {
    let c = s[i];
    if (quoted) {
      if (c === '"') {
        if (s[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          quoted = false;
          after = true;
        }
      } else cell += c;
    } else if (after) {
      if (c === ',') {
        row.push(cell);
        cell = '';
        after = false;
      } else if (c === '\r' || c === '\n') {
        row.push(cell);
        rows.push(row);
        row = [];
        cell = '';
        after = false;
        if (c === '\r' && s[i + 1] === '\n') i++;
      } else throw Error('引用符の後に不正な文字があります');
    } else if (c === '"') {
      if (cell) throw Error('引用符の位置が不正です');
      quoted = true;
    } else if (c === ',') {
      row.push(cell);
      cell = '';
    } else if (c === '\r' || c === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
      if (c === '\r' && s[i + 1] === '\n') i++;
    } else cell += c;
  }
  if (quoted) throw Error('引用符が閉じられていません');
  if (cell || row.length || after) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}
function readCSV(s) {
  let rows = parseCSV(s);
  let h = rows.findIndex((r) => r[0] === '日程');
  if (h < 1 || rows[h].length < 2)
    throw Error('「日程」と回答者の行が見つかりません');
  let names = rows[h].slice(1),
    comment = rows.findIndex((r, i) => i > h && r[0] === 'コメント');
  if (comment >= 0 && rows.slice(comment + 1).some(row => row.some(cell => cell.trim())))
    throw Error('コメントの後に追加の行があります');
  let dates = rows.slice(h + 1, comment < 0 ? rows.length : comment);
  if (!dates.length) throw Error('日程が見つかりません');
  for (const r of [...dates, ...(comment < 0 ? [] : [rows[comment]])])
    if (r.length !== names.length + 1)
      throw Error('回答欄の数が回答者名の数と一致しません');
  return {
    title: rows[0][0],
    description: rows
      .slice(1, h)
      .map((r) => r.join(','))
      .join('\n'),
    names,
    dates,
    comments: comment < 0 ? names.map(() => '') : rows[comment].slice(1),
  };
}
function status(x) {
  let v = x.trim();
  if (v === '◯' || v === '○' || v === '〇') return '○';
  if (v === '△') return '△';
  if (v === '×' || v === '✕') return '×';
  if (!v || v === '未回答') return '未回答';
  throw Error('未対応の回答記号: ' + v);
}
function normalized(s) {
  return s.normalize('NFKC').replace(/[\s\u3000]/g, '');
}
function suggestions(names, roster) {
  let n = names.map(normalized),
    r = roster.map((x) => normalized(x.name));
  return names.map((_, i) => {
    let ids = roster.filter((x, j) => r[j] && r[j] === n[i]);
    return ids.length === 1 && n.filter((x) => x === n[i]).length === 1
      ? [ids[0].id]
      : [];
  });
}
function validate(data, dateIndex, roster, mapping) {
  if (!roster.length) throw Error('対象者名簿を登録してください');
  if (!data.dates[dateIndex]) throw Error('対象日程を選択してください');
  let used = new Set();
  data.names.forEach((name, i) => {
    let m = mapping[i];
    if (!m || (!m.ignore && (!m.ids || !m.ids.length)))
      throw Error('すべての回答者を対応づけるか対象外にしてください');
    if (m.ignore && m.ids && m.ids.length)
      throw Error('対象外と対象者の選択は同時にできません');
    for (let id of m.ids || []) {
      if (!roster.some((x) => x.id === id))
        throw Error('名簿に存在しない対象者です');
      if (used.has(id)) throw Error('同じ対象者が複数の回答に対応しています');
      used.add(id);
    }
    status(data.dates[dateIndex][i + 1]);
  });
  return true;
}
function mapResponses(data, dateIndex, roster, mapping) {
  validate(data, dateIndex, roster, mapping);
  let answers = Object.create(null);
  data.names.forEach((name, i) => {
    for (let id of mapping[i].ids || [])
      answers[id] = {
        status: status(data.dates[dateIndex][i + 1]),
        respondent: name,
        comment: data.comments[i] || '',
      };
  });
  return {
    roster: roster.map(({id, name}) => ({id, name})),
    date: data.dates[dateIndex][0],
    csvTitle: data.title,
    description: data.description,
    answers,
  };
}
function results(state) {
  return (state.roster || []).map((p) => ({
    ...p,
    ...((Object.prototype.hasOwnProperty.call(state.answers, p.id) ? state.answers[p.id] : null) || {
      status: '未回答',
      respondent: '',
      comment: '',
    }),
  }));
}
export { readCSV, suggestions, mapResponses, results };
