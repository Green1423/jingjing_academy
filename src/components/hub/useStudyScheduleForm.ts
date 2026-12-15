import { useState } from 'react';
import type { FormEvent } from 'react';
import type { AcademyStore } from '@/store/types';

export type ScheduleTaskKind = 'quiz' | 'flashcard-review' | 'socratic-check';

/** State and submit logic for the inline "新增学习任务" form. */
export function useStudyScheduleForm(
  notebookTitle: string,
  addStudySchedule: AcademyStore['addStudySchedule'],
) {
  const [addingTask, setAddingTask] = useState(false);
  const [taskTitle, setTaskTitle] = useState('');
  const [taskTopic, setTaskTopic] = useState('');
  const [taskKind, setTaskKind] = useState<ScheduleTaskKind>('quiz');
  const [taskDelayMins, setTaskDelayMins] = useState(60);
  const [taskRepeatMins, setTaskRepeatMins] = useState(1440);

  const toggleAddingTask = () => setAddingTask((v) => !v);

  const cancelAddingTask = () => setAddingTask(false);

  const handleAddLearningTask = (e: FormEvent) => {
    e.preventDefault();
    if (!taskTitle.trim()) return;
    const topic = taskTopic.trim() || notebookTitle;
    const prompt =
      taskKind === 'flashcard-review'
        ? `请开启词卡模式（flashcard）带我复习「${topic}」的核心概念与高频术语，考释义和拼写。`
        : taskKind === 'socratic-check'
          ? `请用苏格拉底反问模式对我进行「${topic}」深度抽查，通过提问检验真实理解。`
          : `请拉起互动试题模式（exam）为我出一套 5 题的「${topic}」限时抽查小测卷！`;
    const label =
      taskRepeatMins > 0
        ? taskRepeatMins === 1440
          ? '每天定时抽查'
          : `每隔 ${Math.round(taskRepeatMins / 60) || taskRepeatMins}${taskRepeatMins >= 60 ? '小时' : '分钟'}`
        : `${taskDelayMins} 分钟后单次抽查`;
    addStudySchedule({
      title: taskTitle.trim(),
      topic,
      prompt,
      kind: taskKind,
      scheduleLabel: label,
      intervalMinutes: taskRepeatMins > 0 ? taskRepeatMins : null,
      nextRunAt: new Date(Date.now() + taskDelayMins * 60_000).toISOString(),
      enabled: true,
    });
    setTaskTitle('');
    setTaskTopic('');
    setAddingTask(false);
  };

  return {
    addingTask,
    taskTitle,
    setTaskTitle,
    taskTopic,
    setTaskTopic,
    taskKind,
    setTaskKind,
    taskDelayMins,
    setTaskDelayMins,
    taskRepeatMins,
    setTaskRepeatMins,
    toggleAddingTask,
    cancelAddingTask,
    handleAddLearningTask,
  };
}

export type StudyScheduleForm = ReturnType<typeof useStudyScheduleForm>;
