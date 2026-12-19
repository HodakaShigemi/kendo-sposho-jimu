type Choices = Record<'summary' | 'next' | 'owner', string[]>;

const templates = {
  交流大会: {
    summary: ['準備中', '回答を取りまとめ中', '準備完了'],
    next: ['不足品を確認する', '先生に相談する', '保護者に連絡する'],
    owner: ['事務局', '備品担当', '引率担当'],
  },
  公式大会: {
    summary: ['要項を確認中', '申込準備中', '申込済み'],
    next: ['申込内容を確認する', '主催者に提出する', '参加費を確認する'],
    owner: ['事務局', '申込担当', '会計担当'],
  },
} satisfies Record<string, Choices>;

// Public build configuration. Use opaque tournament IDs and role names only.
const types = new Map<string, keyof typeof templates>([
  ['winter', '交流大会'],
  ['newyear', '公式大会'],
]);

export function choicesFor(id: string): Choices | undefined {
  const type = types.get(id);
  return type && templates[type];
}
