// Called after structural validation; no storage or platform APIs are used.
export function graphIssues(tournament, path = '') {
  const issues = [];
  const byId = new Map();
  const issue = (at, message) => issues.push({path: at, keyword: 'dependencyGraph', message});
  tournament.tasks.forEach((task, index) => {
    if (byId.has(task.id)) issue(`${path}/tasks/${index}/id`, '大会内の業務IDが重複しています。');
    byId.set(task.id, task);
    if (task.tournamentId !== tournament.id) issue(`${path}/tasks/${index}/tournamentId`, '所属する大会IDと一致しません。');
  });
  tournament.tasks.forEach((task, index) => {
    task.dependsOn.forEach((id, dependencyIndex) => {
      if (!byId.has(id)) issue(`${path}/tasks/${index}/dependsOn/${dependencyIndex}`, '同じ大会に前提業務が存在しません。');
    });
  });
  if (issues.length) return issues;

  const remaining = new Map(tournament.tasks.map(task => [task.id, task.dependsOn.length]));
  const children = new Map(tournament.tasks.map(task => [task.id, []]));
  for (const task of tournament.tasks) for (const dependency of task.dependsOn) children.get(dependency).push(task.id);
  const queue = tournament.tasks.filter(task => remaining.get(task.id) === 0).map(task => task.id);
  for (let index = 0; index < queue.length; index++) {
    for (const id of children.get(queue[index])) {
      remaining.set(id, remaining.get(id) - 1);
      if (remaining.get(id) === 0) queue.push(id);
    }
  }
  if (queue.length !== tournament.tasks.length) issue(`${path}/tasks`, '前提業務に循環があります。');
  return issues;
}
