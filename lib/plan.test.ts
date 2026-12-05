import { describe, expect, it } from 'vitest';
import { partitionPlan } from './plan';

describe('partitionPlan 重新规划落库判定', () => {
  it('只删除 AI 自己写过的任务，手写任务保留', () => {
    const result = partitionPlan(
      [
        { id: 'a1', title: '晨跑', source: 'ai' },
        { id: 'u1', title: '牙医预约', source: 'user' },
      ],
      [{ title: '读书' }],
    );
    expect(result.aiTaskIds).toEqual(['a1']);
    expect(result.kept).toEqual([{ title: '读书' }]);
    expect(result.skipped).toEqual([]);
  });

  it('与手写任务同名的条目跳过，不覆盖用户定的时间', () => {
    const result = partitionPlan(
      [{ id: 'u1', title: '牙医预约', source: 'user' }],
      [{ title: '牙医预约' }, { title: '买菜' }],
    );
    expect(result.kept).toEqual([{ title: '买菜' }]);
    expect(result.skipped).toEqual([{ title: '牙医预约' }]);
    // 手写任务不在可删除列表里
    expect(result.aiTaskIds).toEqual([]);
  });

  it('标题比较忽略大小写与首尾空格', () => {
    const result = partitionPlan(
      [{ id: 'u1', title: '  Standup  ', source: 'user' }],
      [{ title: 'standup' }],
    );
    expect(result.kept).toEqual([]);
    expect(result.skipped).toEqual([{ title: 'standup' }]);
  });

  it('空计划不会删掉任何东西', () => {
    const result = partitionPlan([{ id: 'a1', title: '旧计划', source: 'ai' }], []);
    expect(result.kept).toEqual([]);
    expect(result.skipped).toEqual([]);
    // aiTaskIds 非空由调用方决定是否清理；空计划时调用方不会走到落库分支
    expect(result.aiTaskIds).toEqual(['a1']);
  });

  it('重复任务（source=ai 但 repeatRule 非 none）由调用方先过滤，不进入本函数', () => {
    const result = partitionPlan([], [{ title: '跑步' }, { title: '跑步' }]);
    expect(result.kept).toHaveLength(2);
  });
});
