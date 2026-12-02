'use client'

import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { chineseText, type ReceptionTranslate } from '@/features/reception/language'
import './reception-language.css'

export type ReceptionLanguage = 'zh' | 'en'
const preferenceKey = 'teenova.reception.language'
const translators: Record<ReceptionLanguage, ReceptionTranslate> = {zh: chineseText, en: (_chinese, english) => english}
const LanguageContext = createContext({
  language: 'zh' as ReceptionLanguage,
  t: translators.zh,
  setLanguage: (_language: ReceptionLanguage) => {},
})

export const useReceptionLanguage = () => useContext(LanguageContext)

export function ReceptionLanguageProvider({children}: {children: ReactNode}) {
  const [language, update] = useState<ReceptionLanguage>('zh')
  useEffect(() => {
    try { if (localStorage.getItem(preferenceKey) === 'en') update('en') } catch { /* Storage is optional. */ }
  }, [])
  function setLanguage(value: ReceptionLanguage) {
    update(value)
    try { localStorage.setItem(preferenceKey, value) } catch { /* Keep the choice for this visit. */ }
  }
  return <LanguageContext.Provider value={{language, t: translators[language], setLanguage}}>{children}</LanguageContext.Provider>
}

export function ReceptionLanguageSwitch() {
  const {language, setLanguage, t} = useReceptionLanguage()
  return <div className="rc-language-switch" role="group" aria-label={t('工作台语言', 'Desk language')}>
    <button type="button" lang="zh-CN" aria-pressed={language === 'zh'} onClick={() => setLanguage('zh')}>中文</button>
    <button type="button" lang="en" aria-pressed={language === 'en'} onClick={() => setLanguage('en')}>English</button>
  </div>
}

export function ReceptionFrame({children, backToQueue}: {children: ReactNode; backToQueue?: boolean}) {
  const {language, t} = useReceptionLanguage()
  return <div className="reception-desk" lang={language === 'zh' ? 'zh-CN' : 'en'}>
    <header className="rc-mast"><strong>OtahuhuPrintingShop</strong>
      <span>{t('接待工作台', 'Reception desk')}</span><ReceptionLanguageSwitch/>
    </header>
    {backToQueue && <nav aria-label={t('接待导航', 'Reception navigation')}>
      <a href="/admin/reception">{t('返回工单总览', 'Back to work orders')}</a>
    </nav>}
    {children}
  </div>
}

const englishMessages: Record<string, string> = {
  '正在读取照片…': 'Reading photos…',
  '正在重新上传材料…': 'Retrying material upload…',
  '正在准备所选材料…': 'Preparing selected materials…',
  '准备文字原稿…': 'Preparing source text…',
  '准备手稿…': 'Preparing handwriting…',
  '完成当前笔画后保存…': 'Saving after the current stroke…',
  '正在保存…': 'Saving…',
  '正在找回工单…': 'Recovering work order…',
  '正在打开工单…': 'Opening work order…',
  '正在更新状态…': 'Updating status…',
  '材料上传失败。': 'Material upload failed.',
  '接待原稿照片读取失败，请重试或移除后重新添加。': 'Could not read the source photo. Retry, or remove it and add it again.',
  '识别失败，可以手动填写。': 'Recognition failed. You can fill in the work order manually.',
  '保存期间有新的修改，请再次点击打印以保存最新内容。': 'There were changes during the save. Select Print again to save the latest changes.',
  '保存失败，可以重试。': 'Could not save. Please try again.',
  '工单已在另一处更新。此 PDF 已存为旧版，请重新载入工单后打印当前版本。': 'The work order changed elsewhere. This PDF was saved as a previous version. Reload the order to print its current version.',
  '工单已在另一处更新，请重新载入工单后打印当前版本。': 'The work order changed elsewhere. Reload it to print the current version.',
  '找回失败，请重试。': 'Could not recover the work order. Please retry.',
  '打开失败。': 'Could not open the work order.',
  '状态更新失败。': 'Could not update the status.',
  '无法读取手稿，请重试。': 'Could not read the handwriting. Please retry.',
  '删除失败，请稍后重试。': 'Could not delete. Please retry.',
  '请转存 PDF 或 CSV，也可以选择 JPG、PNG、WebP 或 UTF-8 TXT。': 'Choose a PDF, CSV, JPG, PNG, WebP or UTF-8 TXT file.',
  '文件为空。请选择其他文件。': 'The file is empty. Choose another file.',
  '文件过大。请缩小文件或拆分后重新上传。': 'The file is too large. Reduce its size or split it before uploading again.',
  '材料合计超出容量。请缩小文件或移除部分材料。': 'The materials exceed the total size limit. Reduce or remove some files.',
  '补充描述超出长度上限，请缩短后重试。': 'The additional description is too long. Shorten it and retry.',
  '材料合计超出容量。': 'The materials exceed the total size limit.',
  '文件超出容量上限，请移除或拆分后重新添加。': 'The file is too large. Remove it or split it before adding it again.',
  '原件已到期，请移除或重新添加该文件。': 'The original has expired. Remove the file or add it again.',
  '原件已到期或不可用，请重新添加该文件。': 'The original has expired or is unavailable. Add the file again.',
  '原件读取失败，请稍后重试。': 'Could not read the original. Please retry.',
  '上传失败，请重试或移除该文件。': 'Upload failed. Retry or remove the file.',
  'PDF 页数超出上限，请拆分文件后重新添加。': 'The PDF exceeds the page limit. Split it before adding it again.',
  '无法读取这份 PDF，请解密或重新导出 PDF 后再添加。': 'Could not read the PDF. Unlock it or export it again before adding it.',
  '上传连接中断，请重试或移除该文件。': 'The upload was interrupted. Retry or remove the file.',
  '文件大小超出上限，请压缩文件后再添加。': 'The file exceeds the size limit. Compress it before adding it again.',
  '请至少添加一份材料。': 'Add at least one source file.',
  '当前没有启用同时支持所选材料类型的 OpenAI 模型。可查看原件并手动填写。': 'No enabled OpenAI model supports all selected file types. Refer to the originals and complete the order manually.',
  '正在上传并校验材料…': 'Uploading and checking materials…',
  '正在联合识别所选材料…': 'Reading the selected materials together…',
  '请先粘贴客户的订单文字。': 'Paste the customer’s order text first.',
  '文字超过 20,000 字符，请缩短后重试。': 'The text exceeds 20,000 characters. Shorten it and retry.',
  '请重新选择接待原稿。': 'Select the source again.',
  '当前没有启用 OpenAI 识别模型，可以直接填写工作单。': 'No OpenAI recognition model is enabled. You can complete the order manually.',
  '当前没有启用 OpenAI 图片模型，可以直接填写工作单。': 'No OpenAI image model is enabled. You can complete the order manually.',
  '正在保存文字原稿…': 'Saving the source text…',
  '正在保存手稿…': 'Saving the handwriting…',
  '正在识别文字原稿…': 'Reading the source text…',
  '正在识别手稿…': 'Reading the handwriting…',
  '此次识别失败，可以对照原稿填写。': 'Recognition failed. Refer to the original and complete the order manually.',
  '识别未完成，可以重试或手动填写。': 'Recognition did not finish. Retry or enter the details manually.',
  '识别仍在后台运行。再次点击识别可查看结果，也可以手动填写。': 'Recognition is still running. Select recognition again to see the result, or enter the details manually.',
}

// Recognition and upload helpers report messages independently of the current UI language.
export function receptionMessage(message: string, language: ReceptionLanguage): string {
  if (language === 'zh') return message
  function translateLine(line: string): string {
    const separator = line.lastIndexOf(' · ')
    const start = separator === -1 ? 0 : separator + 3
    const detail = line.slice(start)
    const translated = Object.prototype.hasOwnProperty.call(englishMessages, detail) ? englishMessages[detail] : detail
      .replace(/^最多 (\d+) 份材料（补充描述计一份）。请移除其他文件后再添加。$/, 'Limit: $1 materials including the description. Remove another file first.')
      .replace(/^每批最多 (\d+) 份材料（补充描述计一份）。$/, 'Each batch can contain up to $1 materials including the description.')
      .replace(/^PDF 超出 (\d+) 页上限，请移除或拆分后重新添加。$/, 'The PDF exceeds the $1-page limit. Remove it or split it before adding it again.')
    return line.slice(0, start) + translated
  }
  return message.split('\n').map(translateLine).join('\n')
}
