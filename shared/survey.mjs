import {error, result} from './task-update.mjs';

// Only the participant page. Never accept organizer links, fragments or extra parameters.
export function isSurveyUrl(value) {
  return typeof value === 'string' && /^https:\/\/chouseisan\.com\/s\?h=[a-f0-9]{32}$/.test(value);
}

export function validSurveys(tournament, surveys) {
  const seen = new Set();
  return Array.isArray(surveys) && surveys.every(({taskId,url}) => {
    if (!isSurveyUrl(url) || seen.has(taskId) ||
        !tournament.tasks.some(t => t.id === taskId && t.source === 'participation')) return false;
    seen.add(taskId);
    return true;
  });
}

export function planSurvey(task, previous, request, now, newVersion) {
  if (!request || typeof request.version !== 'string' || !request.version.trim() ||
      (request.url !== '' && !isSurveyUrl(request.url))) return error('VALIDATION_ERROR');
  const changed = request.url !== previous;
  if (changed && request.version !== task.version) return error('VERSION_CONFLICT');
  const updated = changed ? {...task, updated:now(), version:newVersion()} : task;
  return result(200, {ok:true, data:{task:updated, surveyUrl:request.url, changed}});
}
