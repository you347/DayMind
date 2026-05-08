import { NextResponse } from 'next/server';

export async function POST(req: Request) {
  try {
    // 1. 改为接收 messages 数组，实现短期记忆
    const { messages } = await req.json();

    const response = await fetch(process.env.AI_API_URL as string, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${process.env.AI_API_KEY}`,
      },
      body: JSON.stringify({
        model: 'qwen-plus', // 或者 deepseek-chat，取决于你的环境变量配置
        messages: [
          {
            role: 'system',
            content: `你是一个名叫 DayMind 的治愈系助手。
            
            【能力 1：生成计划】
            如果用户提到想要计划、感到累、或者需要安排时间，请在回复末尾添加包裹在 <PLAN> 标签中的 JSON 数据。
            格式：<PLAN>[{"id":"1","time":"10:00 AM","title":"任务名称","desc":"描述","color":"blue","icon":"Briefcase"}]</PLAN>
            
            【能力 2：感知情绪】
            你必须分析用户的情绪状态和能量值。请在回复末尾额外添加一个 <META> 标签，输出 JSON 格式的数据。
            参数：
            - mood: "happy", "sad", "anxious", "tired", "focused", "peaceful" 之一。
            - energy: 0-100 的整数，代表精力和状态。
            格式：<META>{"mood": "tired", "energy": 30}</META>

            请确保在回复文本之后输出这些标签，不要让标签影响你回复的温暖语气。`
          },
          // 2. 展开传入的消息数组，让 AI 看到对话历史
          ...messages
        ],
        stream: false
      }),
    });

    const data = await response.json();

    if (!response.ok || data.error) {
      console.error('API 报错详情:', data);
      return NextResponse.json(
        { error: `API 报错: ${data.error?.message || '未知错误'}` },
        { status: response.status }
      );
    }

    const reply = data.choices?.[0]?.message?.content || '未获取到有效回复';
    return NextResponse.json({ reply });

  } catch (error) {
    console.error('网络请求失败:', error);
    return NextResponse.json({ error: '连接 AI 失败，请检查网络或配置' }, { status: 500 });
  }
}