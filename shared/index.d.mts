/** Shared v1 boundary types. Runtime JSON Schema remains authoritative. */
export type TaskState = '未着手' | '対応中' | '返答待ち' | '完了' | '対象外';
export type EditableField = 'state' | 'summary' | 'next' | 'owner' | 'waiting' | 'due' | 'priority';
export interface User {uid: string; displayName: string; role: 'editor' | 'viewer'}
export interface Task {
  id: string; tournamentId: string; name: string; state: TaskState;
  summary: string; next: string; owner: string; waiting: string; due: string;
  priority?: boolean; dependsOn: string[]; updated: string; version: string;
  source: 'manual' | 'participation'; editableFields: EditableField[];
}
export interface Tournament {id: string; name: string; date: string; place: string; tasks: Task[]}
export interface TaskRef {tournamentId: string; taskId: string}
export interface PatchRequest {version: string; changes: Partial<Pick<Task, EditableField>>}
export interface DashboardData {user: User; tournaments: Tournament[]}
export interface PatchData {task: Task; changed: boolean; stateChanged: boolean}
export type ApiBody<T> = {ok: true; data: T} | {ok: false; error: {code: string; message: string}};
export interface ApiResult<T> {status: number; headers: Record<string, string>; body: ApiBody<T>}
export interface DashboardApi {
  loadDashboard(): Promise<ApiResult<DashboardData>>;
  updateTask(reference: TaskRef, request: PatchRequest): Promise<ApiResult<PatchData>>;
}
export interface ParticipationInput {
  csv: string;
  dateIndex: number;
  roster: {id: string; name: string}[];
  mapping: {ids: string[]; ignore?: boolean}[];
}
export function isSurveyUrl(value: unknown): value is string;
export interface ParticipationService {
  survey(ref: TaskRef, request: {version:string; url:string}): Promise<ApiResult<{task:Task; surveyUrl:string; changed:boolean}>>;
  surveyLink(ref: TaskRef): Promise<ApiResult<{task:Task; surveyUrl?:string}>>;
  detail(ref: TaskRef): Promise<ApiResult<{task:Task; detail:ParticipationDetail | null; summary?:ParticipationSummary | null; surveyUrl?:string}>>;
  preview(ref: TaskRef, input: ParticipationInput): Promise<ApiResult<{summary: ParticipationSummary}>>;
  confirm(ref: TaskRef, input: ParticipationInput & {version: string}): Promise<ApiResult<{
    summary: ParticipationSummary; task: Task; changed: boolean;
  }>>;
  get(ref: TaskRef): Promise<ApiResult<{summary: ParticipationSummary | null; task: Task}>>;
}
export interface DashboardMock extends DashboardApi {
  participation: ParticipationService;
  setSession(session: {user: User | null; allowed?: boolean}): void;
  failNext(operation: 'loadDashboard' | 'updateTask' | 'confirmParticipation', options?: {afterCommit?: boolean}): void;
}
export function createDashboardMock(options?: {tournaments?: Tournament[]; user?: User; allowed?: boolean; now?: () => string}): DashboardMock;
export type PhaseKind = 'ready' | 'reply' | 'blocked' | 'done';
export function analyzeTournament(tournament: Tournament): {tasks: {id: string; kind: PhaseKind; label: string; blockerIds: string[]}[]; counts: Record<PhaseKind, number>};
export function isPending(task: Task): boolean;
export function getEditableFields(source: Task['source'], role: User['role']): EditableField[];
export function validateContract(name: string, value: unknown): {valid: boolean; issues: {path: string; keyword: string; message: string}[]};
export function assertContract<T>(name: string, value: T): T;
export class ContractValidationError extends Error {issues: {path: string; keyword: string; message: string}[]}
export interface ParticipationSummary {
  tournamentId: string; taskId: string; version: string;
  rosterStatus: 'missing' | 'incomplete' | 'ready'; targetCount: number | null;
  answers: {yes: number; maybe: number; no: number; unanswered: number} | null;
  unmappedAnswerGroups: number; lastImportedAt: string;
}
export function assessParticipation(summary: ParticipationSummary): {kind: string; answeredCount: number | null; unansweredCount: number | null; undecidedCount: number | null; canComplete: boolean};
export function matchesParticipationTask(task: Task, summary: ParticipationSummary): boolean;
export function matchesAnswers(members: ParticipationDetail['members'], answers: ParticipationSummary['answers']): boolean;
export interface ParticipationDetail {
  date: string;
  members: {id:string; name:string; status:string; respondent:string; comment:string}[];
}
export function readCSV(csv:string): {title:string; names:string[]; dates:string[][]; comments:string[]};
export function suggestions(names:string[], roster:ParticipationInput['roster']): string[][];
export function mapResponses(data:ReturnType<typeof readCSV>, dateIndex:number, roster:ParticipationInput['roster'], mapping:ParticipationInput['mapping']): unknown;
export function results(detail:unknown): ParticipationDetail['members'];
