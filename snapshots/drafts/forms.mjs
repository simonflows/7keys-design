export function validateInquiry(data = {}) {
  const errors = {};
  const name = String(data.name ?? '').trim();
  const phone = String(data.phone ?? '').trim();
  if (name.length < 2 || name.length > 80) errors.name = 'Укажите имя: от 2 до 80 символов.';
  if (!/^\+?[\d\s()\-]+$/.test(phone) || phone.replace(/\D/g, '').length < 10 || phone.replace(/\D/g, '').length > 15) {
    errors.phone = 'Укажите телефон с кодом города или оператора.';
  }
  if (!['preschool', ...Array.from({ length: 11 }, (_, i) => String(i + 1))].includes(String(data.grade ?? ''))) errors.grade = 'Выберите класс или предшколу.';
  if (data.mode === 'first' && String(data.grade ?? '') !== '1') errors.grade = 'Для поступления в первый класс выберите 1 класс.';
  if (data.mode === 'transfer' && data.grade === 'preschool') errors.grade = 'Для перевода выберите школьный класс.';
  return { valid: Object.keys(errors).length === 0, errors };
}

export function createMailto(data) {
  if (!validateInquiry(data).valid) return '';
  const grade = data.grade === 'preschool' ? 'Предшкола' : `${data.grade} класс`;
  const mode = ({ first: 'Поступление в первый класс', transfer: 'Перевод из другой школы', tour: 'Знакомство со школой' })[data.mode] ?? 'Знакомство со школой';
  const body = `Здравствуйте! Хотим познакомиться со школой «7 ключей».\n\n${mode}\n${grade}\nИмя: ${String(data.name).trim()}\nТелефон: ${String(data.phone).trim()}\n\n${String(data.message ?? '').trim()}`;
  return `mailto:school7keys@rbiu.ru?subject=${encodeURIComponent(`${mode} — ${grade}`)}&body=${encodeURIComponent(body)}`;
}
