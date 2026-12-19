import {createDashboardMock, type ParticipationService, type DashboardApi, type TaskRef, type PatchRequest} from '../../shared/index.mjs';

const mock = createDashboardMock();
async function connected() {
  if (!navigator.onLine) throw new Error('通信できません。入力は保持しています。接続後にもう一度お試しください。');
  await new Promise(resolve => setTimeout(resolve, 180));
  if (!navigator.onLine) throw new Error('通信が切れました。保存は確認できていません。入力は保持しています。');
}
export const api: DashboardApi = {
  async loadDashboard() {await connected(); return mock.loadDashboard();},
  async updateTask(reference, request) {await connected(); return mock.updateTask(reference, request);},
};
export const demo = {
  failLoad() {mock.failNext('loadDashboard');},
  async prepareSave(scenario: string, ref: TaskRef, request: PatchRequest) {
    if (scenario === 'failure') mock.failNext('updateTask');
    if (scenario === 'lost') mock.failNext('updateTask', {afterCommit: true});
    if (scenario === 'conflict') {
      const loaded = await mock.loadDashboard();
      if (!loaded.body.ok) throw new Error(loaded.body.error.message);
      const task = loaded.body.data.tournaments.find(t => t.id === ref.tournamentId)?.tasks.find(t => t.id === ref.taskId);
      if (!task) throw new Error('対象の業務がありません。');
      const field = task.editableFields.includes('summary') ? 'summary' : 'owner';
      // Ensure this update differs from both the current record and the user's draft.
      const value = `${field === 'summary' ? '別の画面で更新した概要' : '別の担当'}（${Date.now()}）`;
      const result = await mock.updateTask(ref, {version: request.version, changes: {[field]: value}});
      if (!result.body.ok) throw new Error(result.body.error.message);
    }
  },
};
export const participation:ParticipationService = {
  async survey(ref, input) {await connected(); return mock.participation.survey(ref, input);},
  async surveyLink(ref) {await connected(); return mock.participation.surveyLink(ref);},
  async detail(ref) {await connected(); return mock.participation.detail(ref);},
  async get(ref) {await connected(); return mock.participation.get(ref);},
  async preview(ref, input) {await connected(); return mock.participation.preview(ref, input);},
  async confirm(ref, input) {await connected(); return mock.participation.confirm(ref, input);},
};
