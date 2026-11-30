import { getPalaceEditorApi } from '@/modules/content/public'
import type { QuizRuntimeState } from '@/modules/quiz/public'
import type { FreestyleCard } from '@/shared/api/contracts'
import { formatQuizCorrectAnswer, formatQuizSelectedAnswer } from '@/widgets/quiz-wrong-export/quizAnswerCopyText'
import type { QuizUnitBindingData } from '../quizUnitBindingData'
import {
  computeUnitPreviewCoverage,
  extractUnitKnowledgePoints,
  type StoredPreviewSession,
} from './previewModel'
import type { RemediationQuestionItem } from './remediationJsonParser'
import type { UnitLiveSnapshot } from './unitStatusModel'
import type { AutomaticRemediationJob } from './useAutomaticRemediation'

export interface PreviewUnitMaterial {
  unitId: string
  unitTitle: string
  palaceId: number
  palaceTitle: string
  outline: string
  allPoints: string[]
  coveredPoints: string[]
  uncoveredPoints: string[]
}

const PREVIEW_JSON_PROTOCOL = `【预习基础题紧凑 JSON 协议】
只输出单个合法 JSON 对象：\`{"q":[...]}\`（严禁寒暄或多余说明，建议紧凑单行输出）。
每题共用字段：\`u\` 所属单元名 / \`cov\` 本题覆盖的知识点名数组（严格取自下方待覆盖清单） / \`tier\` 固定填 \`"L1"\` / \`type\` 题型 / \`stem\` 题干 / \`trap\` 一句易记口诀或提醒 / \`exp\` 30~60字清晰基础讲解。
优先用多点扫盲题型一题扫平一片知识点：
1. \`matching\`（连线 3~5 组）：\`pairs:[["左项","右项"],...]\`
2. \`categorization\`（归类 2~3 类 × 4~6 项）：\`groups:{"类目":["项1","项2"]}\`
3. \`ordering\`（排序 3~5 步，按正解顺序给）：\`order:["第1步","第2步",...]\`
4. \`statement_set\`（连判 3~4 条）：\`statements:[["陈述句",true],["错句",false,"一句纠偏"]]\`
5. \`cloze_choice\`（词卡填空 2~3 空）：\`template:"含{{正解1}}与{{正解2}}"\`,\`distractors:["干扰1","干扰2"]\`
6. \`single_choice\`（单选）：\`options:["A","B","C","D"]\`,\`answer:"B"\`
7. \`true_false\`（判断）：\`answer:true|false\`,\`false_exp:"错因"\`

【示例】
{"q":[{"u":"朱子读书法","cov":["循序渐进","熟读精思","居敬持志"],"tier":"L1","type":"matching","stem":"将朱子读书法条目与核心含义连线：","pairs":[["循序渐进","量力而行、由浅入深"],["熟读精思","读懂字面并深入思考"],["居敬持志","端正态度并立定志向"]],"trap":"六法中居敬持志是根本前提","exp":"朱子读书法六条核心对应关系，先记住每条的关键词。"}]}`

export function buildChapterPreviewPrompt({
  palaceTitle,
  units,
  focusUncoveredOnly = false,
  retryWrongItems = [],
  retryStates = {},
}: {
  palaceTitle: string
  units: readonly PreviewUnitMaterial[]
  focusUncoveredOnly?: boolean
  retryWrongItems?: readonly RemediationQuestionItem[]
  retryStates?: Readonly<Record<number, QuizRuntimeState>>
}): string {
  if (retryWrongItems.length > 0) {
    const wrongBlock = retryWrongItems.map((item, idx) => {
      const selected = formatQuizSelectedAnswer(item, retryStates[item.id]) || '未作答'
      const correct = formatQuizCorrectAnswer(item)
      const cov = item.remediationMeta.coveredNodes?.length
        ? `\n知识点：${item.remediationMeta.coveredNodes.join('、')}`
        : ''
      return `预习错题 ${idx + 1}：${item.stem}${cov}\n我的作答：${selected} ｜ 正确答案：${correct}`
    }).join('\n\n')

    const outlines = units.map((u) => `### 单元：${u.unitTitle}\n${u.outline}`).join('\n\n')

    return `你是中国教育学考研（333/311）章节导学与基础练兵教练。学习者在预习「${palaceTitle}」时答错了以下基础题，请换更清晰的记忆锚点与基础角度，为每道预习错题各出 1 道低门槛巩固题，帮助彻底摸熟后再进入真题。

【出题要求】
1. 低门槛、重清晰记忆，严禁超纲刁难；不要原样照抄旧题干，换连线/连判/词卡填空或清晰对比单选。
2. 每题 \`u\` 填对应单元名，\`cov\` 填覆盖的知识点名，\`exp\` 用 30~60 字讲清核心对应关系。

${PREVIEW_JSON_PROTOCOL}

【参考导图】
${outlines}

【预习错题】
${wrongBlock}`
  }

  const unitBlocks = units.map((unit) => {
    const targets = focusUncoveredOnly && unit.uncoveredPoints.length > 0
      ? unit.uncoveredPoints
      : unit.allPoints
    const coveredLine = unit.coveredPoints.length > 0
      ? `已覆盖（请勿重复）：${unit.coveredPoints.join('、')}\n`
      : ''
    const targetLabel = focusUncoveredOnly && unit.coveredPoints.length > 0
      ? `本批必须补齐的未覆盖知识点（${targets.length} 项）`
      : `待全面覆盖知识点清单（${targets.length} 项）`
    return [
      `### 单元：${unit.unitTitle}`,
      `${coveredLine}${targetLabel}：${targets.join('、')}`,
      `完整导图内容：\n${unit.outline}`,
    ].join('\n')
  }).join('\n\n')

  return `你是中国教育学考研（333/311）章节导学与基础练兵教练。学习者即将进入「${palaceTitle}」真题，但本节生僻点较多，需要先通过一组【全景覆盖、低门槛、高密度】的基础预习题把所有核心人名、著作、时期脉络、流派分类和基本定义摸熟。

【预习出题硬要求】
1. 全景无死角覆盖：下方待覆盖知识点清单中的每一项都尽量落进某道题里，禁止偷懒只出前半段知识点；每题 \`cov\` 必须准确列出该题覆盖到的知识点名称。
2. 骨架优先、一题扫一片：80% 以上优先使用 \`matching\`（人名-著作-主张）、\`ordering\`（阶段脉络）、\`categorization\`（流派分类）、\`cloze_choice\`（核心关键词）、\`statement_set\`（基础辨析），少量穿插清晰 \`single_choice\` / \`true_false\`。
3. 零压力清晰度：以“建立第一印象、分清谁是谁”为目标，题干直白不绕弯，干扰项取自同章概念但不过度刁难；\`exp\` 用 30~60 字点明记忆抓手。
4. 事实严谨：严格依据下方导图内容，不编造导图外内容或年份页码。

${PREVIEW_JSON_PROTOCOL}

【本章预习素材】
${unitBlocks}`
}

const MAX_POINTS_PER_PREVIEW_CHUNK = 22

export async function buildPreviewPackJobs({
  selectedUnits,
  cards,
  bindingData,
  previewSession,
  focusUncoveredOnly = false,
  retryWrongItems = [],
}: {
  selectedUnits: readonly UnitLiveSnapshot[]
  cards: readonly FreestyleCard[]
  bindingData: QuizUnitBindingData | null
  previewSession: StoredPreviewSession
  focusUncoveredOnly?: boolean
  retryWrongItems?: readonly RemediationQuestionItem[]
}): Promise<{
  jobs: AutomaticRemediationJob[]
  unitNodesPatch: Record<string, string[]>
  combinedPrompt: string
}> {
  if (selectedUnits.length === 0) {
    return { jobs: [], unitNodesPatch: {}, combinedPrompt: '' }
  }

  const cardByUnitId = new Map<string, Extract<FreestyleCard, { type: 'mindmap_branch' }>>()
  for (const card of cards) {
    if (card.type === 'mindmap_branch' && card.unit_id) {
      cardByUnitId.set(card.unit_id, card)
    }
  }

  const palaceIds = [...new Set(selectedUnits.map((u) => u.palaceId))]
  const editorByPalace = new Map<number, { title: string; editorDoc: unknown }>()
  await Promise.all(
    palaceIds.map(async (palaceId) => {
      const editor = await getPalaceEditorApi(palaceId)
      editorByPalace.set(palaceId, {
        title: editor.palace?.title ?? '',
        editorDoc: editor.editor_doc,
      })
    }),
  )

  const unitNodesPatch: Record<string, string[]> = {}
  const jobs: AutomaticRemediationJob[] = []

  for (const palaceId of palaceIds) {
    const palaceUnits = selectedUnits.filter((u) => u.palaceId === palaceId)
    const editor = editorByPalace.get(palaceId)
    const palaceTitle = editor?.title || palaceUnits[0]?.palaceTitle || `宫殿 ${palaceId}`

    const materials: PreviewUnitMaterial[] = palaceUnits.map((unit) => {
      const card = cardByUnitId.get(unit.unitId)
      const memberUids = bindingData?.members[unit.unitId] ?? card?.node_uids ?? []
      const extracted = extractUnitKnowledgePoints({
        editorDoc: editor?.editorDoc,
        unitTitle: unit.title,
        memberNodeUids: memberUids,
        anchorUid: card?.anchor_uid,
      })
      unitNodesPatch[unit.unitId] = extracted.points

      const hydratedSession: StoredPreviewSession = {
        ...previewSession,
        unitNodes: { ...previewSession.unitNodes, [unit.unitId]: extracted.points },
      }
      const cov = computeUnitPreviewCoverage(unit.unitId, hydratedSession)
      const coveredSet = new Set(extracted.points.filter((pt) => !cov.uncoveredList.includes(pt)))

      return {
        unitId: unit.unitId,
        unitTitle: unit.title,
        palaceId,
        palaceTitle,
        outline: extracted.outline,
        allPoints: extracted.points,
        coveredPoints: [...coveredSet],
        uncoveredPoints: cov.uncoveredList,
      }
    })

    if (retryWrongItems.length > 0) {
      const palaceWrongs = retryWrongItems.filter((item) => item.remediationMeta.palaceId === palaceId)
      if (palaceWrongs.length > 0) {
        jobs.push({
          palaceId,
          unitIds: materials.map((m) => m.unitId),
          prompt: buildChapterPreviewPrompt({
            palaceTitle,
            units: materials,
            retryWrongItems: palaceWrongs,
            retryStates: previewSession.states,
          }),
        })
      }
      continue
    }

    const activeMaterials = focusUncoveredOnly
      ? materials.filter((m) => m.uncoveredPoints.length > 0 || m.allPoints.length === 0)
      : materials
    const effectiveMaterials = activeMaterials.length > 0 ? activeMaterials : materials

    // Auto-slice large chapters by knowledge-point budget so AI covers the entire chapter faithfully
    let chunk: PreviewUnitMaterial[] = []
    let chunkPoints = 0
    for (const mat of effectiveMaterials) {
      const weight = Math.max(1, (focusUncoveredOnly ? mat.uncoveredPoints.length : mat.allPoints.length) || 1)
      if (chunk.length > 0 && chunkPoints + weight > MAX_POINTS_PER_PREVIEW_CHUNK) {
        jobs.push({
          palaceId,
          unitIds: chunk.map((m) => m.unitId),
          prompt: buildChapterPreviewPrompt({
            palaceTitle,
            units: chunk,
            focusUncoveredOnly,
          }),
        })
        chunk = [mat]
        chunkPoints = weight
      } else {
        chunk.push(mat)
        chunkPoints += weight
      }
    }
    if (chunk.length > 0) {
      jobs.push({
        palaceId,
        unitIds: chunk.map((m) => m.unitId),
        prompt: buildChapterPreviewPrompt({
          palaceTitle,
          units: chunk,
          focusUncoveredOnly,
        }),
      })
    }
  }

  return {
    jobs,
    unitNodesPatch,
    combinedPrompt: jobs.map((j) => j.prompt).join('\n\n========\n\n'),
  }
}
