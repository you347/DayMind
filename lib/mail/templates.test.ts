import { describe, expect, it } from 'vitest';
import {
  CODE_TTL_MINUTES,
  loginCodeMail,
  registerCodeMail,
  resetPasswordMail,
  verificationMail,
} from './templates';

describe('邮件模板', () => {
  it('验证邮件包含验证码、收件人与有效期', () => {
    const mail = verificationMail('a@b.com', '123456', '小满');
    expect(mail.to).toBe('a@b.com');
    expect(mail.subject).toContain('123456');
    expect(mail.text).toContain('小满');
    expect(mail.text).toContain('123456');
    expect(mail.text).toContain(`${CODE_TTL_MINUTES} 分钟`);
    expect(mail.html).toContain('123456');
  });

  it('重置邮件提示所有设备会下线', () => {
    const mail = resetPasswordMail('a@b.com', '654321', '小满');
    expect(mail.subject).toContain('654321');
    expect(mail.text).toContain('654321');
    expect(mail.html).toContain('所有设备');
  });

  it('注册邮件包含账号名与验证码，提示不会建号', () => {
    const mail = registerCodeMail('a@b.com', '111222', 'xiaoman');
    expect(mail.subject).toContain('111222');
    expect(mail.text).toContain('xiaoman');
    expect(mail.text).toContain(`${CODE_TTL_MINUTES} 分钟`);
    expect(mail.text).toContain('忽略这封邮件');
  });

  it('验证码登录邮件包含验证码与安全提示', () => {
    const mail = loginCodeMail('a@b.com', '333444', '小满');
    expect(mail.subject).toContain('333444');
    expect(mail.text).toContain('小满');
    expect(mail.text).toContain('修改密码');
  });

  it('渲染 HTML 时不会把验证码拼进属性或脚本', () => {
    const mail = verificationMail('a@b.com', '000001', '<script>alert(1)</script>');
    expect(mail.html).toContain('&lt;script&gt;');
    expect(mail.html).not.toContain('<script>alert(1)</script>');
  });
});
