import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import api from '../services/api';
import { CardSkeleton } from '../components/LoadingSkeleton';
import ExplainabilityPanel from '../components/ExplainabilityPanel';

const COMPLETION_STORAGE_KEY = 'skillsync.learningPath.completions';

const normalizeSkillName = (name = '') => name.split(' (')[0].trim();
const resourceKey = (r) => (r?.url || r?.title || '').toString();

const loadStoredCompletions = () => {
  try {
    const raw = localStorage.getItem(COMPLETION_STORAGE_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
};

const LearningPath = () => {
  const [learningPath, setLearningPath] = useState(null);
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [adapting, setAdapting] = useState(false);
  const [toast, setToast] = useState(null);
  // completions shape: { [skillName]: { [resourceKey]: true } }
  const [completions, setCompletions] = useState(loadStoredCompletions);
  const navigate = useNavigate();

  useEffect(() => {
    loadLearningPath();
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(COMPLETION_STORAGE_KEY, JSON.stringify(completions));
    } catch {
      // Ignore quota / private-mode errors.
    }
  }, [completions]);

  const isResourceDone = (skillName, resource) => {
    const sk = normalizeSkillName(skillName);
    const rk = resourceKey(resource);
    return Boolean(completions[sk]?.[rk]);
  };

  const toggleResourceDone = (skillName, resource) => {
    const sk = normalizeSkillName(skillName);
    const rk = resourceKey(resource);
    if (!rk) return;
    setCompletions((prev) => {
      const skillMap = { ...(prev[sk] || {}) };
      if (skillMap[rk]) {
        delete skillMap[rk];
      } else {
        skillMap[rk] = true;
      }
      const next = { ...prev, [sk]: skillMap };
      if (Object.keys(skillMap).length === 0) delete next[sk];
      return next;
    });
  };

  const computeWeekProgress = (week) => {
    const resources = week?.resources || [];
    if (resources.length === 0) return { done: 0, total: 0, pct: 0 };
    const sk = normalizeSkillName(week.skill_name);
    const skillMap = completions[sk] || {};
    const done = resources.filter((r) => skillMap[resourceKey(r)]).length;
    return {
      done,
      total: resources.length,
      pct: Math.round((done / resources.length) * 100),
    };
  };

  const computeSkillProgress = (skillName) => {
    if (!learningPath) return 0;
    const sk = normalizeSkillName(skillName);
    const seen = new Set();
    let done = 0;
    let total = 0;
    learningPath.weekly_paths.forEach((week) => {
      if (normalizeSkillName(week.skill_name) !== sk) return;
      const skillMap = completions[sk] || {};
      (week.resources || []).forEach((r) => {
        const rk = resourceKey(r);
        if (!rk || seen.has(rk)) return;
        seen.add(rk);
        total += 1;
        if (skillMap[rk]) done += 1;
      });
    });
    if (total === 0) return 0;
    return Math.round((done / total) * 100);
  };

  const loadLearningPath = async () => {
    try {
      const response = await api.get('/api/learning-path');
      setLearningPath(response.data);
    } catch (error) {
      if (error.response?.status === 404) {
        // No learning path yet
        setLearningPath(null);
      } else {
        console.error('Failed to load learning path:', error);
      }
    } finally {
      setLoading(false);
    }
  };

  const generateLearningPath = async () => {
    setGenerating(true);
    try {
      const response = await api.post('/api/learning-path/generate');
      setLearningPath(response.data);
    } catch (error) {
      console.error('Failed to generate learning path:', error);
      alert(error.response?.data?.detail || 'Failed to generate learning path');
    } finally {
      setGenerating(false);
    }
  };

  const adaptLearningPath = async () => {
    setAdapting(true);
    try {
      // Progress per skill is the fraction of its resources you have ticked
      // off across all weeks. The backend uses these numbers to insert
      // revision weeks (<40%) or accelerate weeks (>80%).
      const seenSkills = new Set();
      const progressData = [];
      learningPath.weekly_paths.forEach((week) => {
        const skill = normalizeSkillName(week.skill_name);
        if (seenSkills.has(skill)) return;
        seenSkills.add(skill);
        progressData.push({
          skill_name: skill,
          progress_percentage: computeSkillProgress(skill),
        });
      });

      const response = await api.post('/api/learning-path/adapt', progressData);
      setLearningPath(response.data.adapted_path);
      setToast({
        type: 'success',
        message: 'Learning path updated based on your performance!',
        explanations: response.data.explanation
      });
      setTimeout(() => setToast(null), 5000);
    } catch (error) {
      console.error('Failed to adapt learning path:', error);
      setToast({
        type: 'error',
        message: error.response?.data?.detail || 'Failed to adapt learning path'
      });
      setTimeout(() => setToast(null), 5000);
    } finally {
      setAdapting(false);
    }
  };

  if (loading) {
    return <CardSkeleton />;
  }

  if (!learningPath) {
    return (
      <div className="card text-center py-12">
        <h2 className="text-2xl font-bold mb-4">No Learning Path Yet</h2>
        <p className="text-gray-600 mb-6">
          Complete skill assessments and set your career goal to generate a personalized learning path.
        </p>
        <button
          onClick={generateLearningPath}
          disabled={generating}
          className="btn-primary"
        >
          {generating ? 'Generating...' : 'Generate Learning Path'}
        </button>
      </div>
    );
  }

  const getResourceIcon = (type) => {
    switch (type) {
      case 'video':
        return '🎥';
      case 'article':
        return '📄';
      case 'course':
        return '📚';
      case 'practice':
        return '💻';
      default:
        return '📖';
    }
  };

  return (
    <div className="space-y-6">
      {/* Toast Notification */}
      {toast && (
        <div className={`card ${
          toast.type === 'success' ? 'bg-green-50 border-green-200' : 'bg-red-50 border-red-200'
        }`}>
          <div className="flex items-start justify-between">
            <div className="flex-1">
              <p className={`font-medium ${
                toast.type === 'success' ? 'text-green-900' : 'text-red-900'
              }`}>
                {toast.message}
              </p>
              {toast.explanations && toast.explanations.length > 0 && (
                <ul className="mt-2 space-y-1">
                  {toast.explanations.map((exp, idx) => (
                    <li key={idx} className={`text-sm ${
                      toast.type === 'success' ? 'text-green-800' : 'text-red-800'
                    }`}>
                      • {exp}
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <button
              onClick={() => setToast(null)}
              className={`ml-4 ${toast.type === 'success' ? 'text-green-600' : 'text-red-600'}`}
            >
              ×
            </button>
          </div>
        </div>
      )}

      <div className="flex justify-between items-center">
        <div>
          <h1 className="text-2xl font-bold">Your Learning Path</h1>
          <p className="text-gray-600 mt-1">
            {learningPath.total_weeks} weeks of personalized learning
          </p>
        </div>
        <div className="flex space-x-3">
          <button
            onClick={adaptLearningPath}
            disabled={adapting || generating}
            className="btn-primary"
          >
            {adapting ? 'Adapting...' : 'Adapt Path'}
          </button>
          <button
            onClick={generateLearningPath}
            disabled={generating || adapting}
            className="btn-secondary"
          >
            {generating ? 'Regenerating...' : 'Regenerate Path'}
          </button>
        </div>
      </div>

      <div className="space-y-4">
        {learningPath.weekly_paths.map((week, index) => (
          <div key={index} className={`card ${week.is_revised ? 'border-2 border-yellow-400 bg-yellow-50' : ''}`}>
            <div className="flex items-start justify-between mb-4">
              <div className="flex-1">
                <div className="flex items-center space-x-2">
                  <h3 className="text-xl font-semibold">
                    Week {week.week_number}: {week.skill_name}
                  </h3>
                  {week.is_revised && (
                    <span className="px-2 py-1 bg-yellow-200 text-yellow-800 text-xs font-medium rounded-full">
                      Revised
                    </span>
                  )}
                </div>
                <p className="text-gray-600 mt-1">
                  Estimated: {week.estimated_hours.toFixed(1)} hours
                </p>
              </div>
              <span
                className={`px-3 py-1 rounded-full text-sm font-medium ${
                  week.status === 'completed'
                    ? 'bg-green-100 text-green-800'
                    : week.status === 'in_progress'
                    ? 'bg-blue-100 text-blue-800'
                    : 'bg-gray-100 text-gray-800'
                }`}
              >
                {week.status.replace('_', ' ')}
              </span>
            </div>

            {/* Explainability Panel for this week */}
            {week.explanation && week.explanation.length > 0 && (
              <div className="mb-4">
                <ExplainabilityPanel 
                  explanations={week.explanation}
                  title={`Why Week ${week.week_number}?`}
                />
              </div>
            )}

            {/* Auto-derived progress for this week, based on ticked resources */}
            {(() => {
              const skillKey = normalizeSkillName(week.skill_name);
              const { done, total, pct } = computeWeekProgress(week);
              const barColor =
                pct >= 80
                  ? 'bg-green-500'
                  : pct >= 40
                  ? 'bg-blue-500'
                  : pct > 0
                  ? 'bg-amber-500'
                  : 'bg-gray-300';
              const hint =
                total === 0
                  ? 'No resources to track for this week.'
                  : pct >= 80
                  ? 'Adapt Path will accelerate this week.'
                  : pct > 0 && pct < 40
                  ? 'Adapt Path will add a revision week.'
                  : pct === 0
                  ? 'Tick resources below as you complete them.'
                  : 'On track — keep going.';
              return (
                <div className="progress-block mb-4">
                  <div className="flex items-center justify-between mb-2">
                    <span className="progress-label">
                      Progress on {skillKey}
                    </span>
                    <span className="progress-value">
                      {done} / {total} completed · {pct}%
                    </span>
                  </div>
                  <div className="progress-track">
                    <div
                      className={`h-full ${barColor} transition-all`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                  <p className="progress-hint">{hint}</p>
                </div>
              );
            })()}

            <div className="space-y-3">
              <h4 className="font-medium text-gray-900">Learning Resources:</h4>
              {week.resources && week.resources.length > 0 ? (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {week.resources.map((resource, resIndex) => {
                    const done = isResourceDone(week.skill_name, resource);
                    return (
                      <div
                        key={resIndex}
                        className={`resource-card ${done ? 'is-done' : ''}`}
                      >
                        <button
                          type="button"
                          onClick={() => toggleResourceDone(week.skill_name, resource)}
                          aria-pressed={done}
                          aria-label={done ? 'Mark as not done' : 'Mark as done'}
                          className={`resource-check ${done ? 'is-done' : ''}`}
                        >
                          {done ? (
                            <svg
                              xmlns="http://www.w3.org/2000/svg"
                              viewBox="0 0 20 20"
                              fill="currentColor"
                              className="w-4 h-4"
                            >
                              <path
                                fillRule="evenodd"
                                d="M16.704 5.296a1 1 0 010 1.408l-7.5 7.5a1 1 0 01-1.408 0l-3.5-3.5a1 1 0 011.408-1.408L8.5 12.092l6.796-6.796a1 1 0 011.408 0z"
                                clipRule="evenodd"
                              />
                            </svg>
                          ) : null}
                        </button>
                        <span className="text-2xl">{getResourceIcon(resource.type)}</span>
                        <div className="flex-1 min-w-0">
                          <h5 className={`resource-title ${done ? 'is-done' : ''}`}>
                            {resource.title}
                          </h5>
                          <p className="resource-type">{resource.type}</p>
                          {resource.url && (
                            <a
                              href={resource.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="resource-link"
                            >
                              Open resource →
                            </a>
                          )}
                        </div>
                        <span className="resource-hours">
                          {resource.estimated_hours}h
                        </span>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <p className="text-gray-500 text-sm">No resources assigned for this week.</p>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};

export default LearningPath;

