from __future__ import annotations

from dataclasses import dataclass

from .ai_prompt_split_seeds import AI_SPLIT_BLOCK_SEEDS
from .ai_prompts import PROMPT_DEFINITIONS

LAYER_ORDER = {
    "role": 10,
    "task": 20,
    "content": 30,
    "boundary": 40,
    "output": 50,
    "quality": 60,
}

LAYER_LABELS = {
    "role": "角色",
    "task": "任务",
    "content": "内容规则",
    "boundary": "边界",
    "output": "输出格式",
    "quality": "质量自检",
}


@dataclass(frozen=True, slots=True)
class PromptBlockSeed:
    key: str
    label: str
    description: str
    layer: str
    sort_order: int
    template: str


@dataclass(frozen=True, slots=True)
class PromptSceneSeed:
    scene_key: str
    prompt_key: str
    block_keys: tuple[str, ...]
    scene_instruction: str
    recommended_block_keys: tuple[str, ...] = ()
    label: str | None = None
    description: str | None = None
    category: str = "其他"


def _scene_display_label(seed: PromptSceneSeed) -> str:
    if seed.label:
        return seed.label
    definition = PROMPT_DEFINITIONS.get(seed.prompt_key)
    return definition.label if definition else seed.scene_key


def _scene_display_description(seed: PromptSceneSeed) -> str:
    if seed.description:
        return seed.description
    definition = PROMPT_DEFINITIONS.get(seed.prompt_key)
    return definition.description if definition else ""


SCENE_CATEGORY_ORDER = (
    "脑图分卡",
    "脑图导入",
    "OCR 与整理",
    "记忆与复习",
    "做题",
    "英语",
    "批量生成",
    "其他",
)


BUILTIN_BLOCKS = (
    PromptBlockSeed(
        key="role.strict_json",
        label="严格 JSON 助手",
        description="要求模型只输出可解析 JSON，不输出解释或 Markdown。",
        layer="role",
        sort_order=10,
        template="你是一个严格输出 JSON 的助手。只输出 JSON，不要输出 Markdown，不要输出解释。",
    ),
    PromptBlockSeed(
        key="role.source_extractor",
        label="忠实资料提取助手",
        description="用于 OCR、转写和资料抽取，不主动组织或补充内容。",
        layer="role",
        sort_order=20,
        template="你是一个忠实的资料提取助手，只处理输入中实际可见或明确提供的内容。",
    ),
    PromptBlockSeed(
        key="content.fidelity",
        label="忠实原文与禁止编造",
        description="保留来源措辞和信息，不总结、删减、改写或编造。",
        layer="content",
        sort_order=10,
        template=(
            "严格保留目标范围内的原文信息，不要总结、删减、改写或补充来源中不存在的内容；"
            "允许按原意拆分并列要点。"
        ),
    ),
    PromptBlockSeed(
        key="content.semantic_preservation",
        label="语义保持",
        description="允许调整表达，但必须保持原意、事实和关键限制。",
        layer="content",
        sort_order=20,
        template="允许调整表达和组织方式，但必须保持原意、事实、条件和关键限制，不得引入新结论。",
    ),
    PromptBlockSeed(
        key="content.literal_ocr",
        label="OCR 逐字提取",
        description="用于文字识别，禁止总结和结构化改写。",
        layer="content",
        sort_order=30,
        template="按自然阅读顺序逐字提取正文；不要总结、解释、补全缺失文字或改写表达。",
    ),
    PromptBlockSeed(
        key="content.knowledge_emphasis",
        label="知识重点标记",
        description="当用户提供重点视觉线索时，用 emphasis_marks 标出原文重点片段。",
        layer="content",
        sort_order=40,
        template=(
            "知识重点（黄色底色）：若本次运行提供了“重点标记线索”，"
            "请按该线索识别教材中的知识重点原文片段，并在对应节点可选输出 emphasis_marks："
            '[{"kind":"highlight","text":"原文子串"}]。'
            "节点 text 保持纯文本；emphasis_marks.text 必须是该节点 text 的子串，不要改写。"
            "不要用 markdown 标记重点；未提供线索时可不输出 emphasis_marks。"
            "产品侧会把 emphasis_marks 渲染为黄色底色。"
        ),
    ),
    PromptBlockSeed(
        key="boundary.document_chapter",
        label="教材章节边界",
        description="按目标范围保留内容，遇到下一同级章节停止。",
        layer="boundary",
        sort_order=10,
        template=(
            "只保留目标范围内的内容；按原文标题、编号、段落建立层级。"
            "遇到下一同级章节标题（如「第X节」）时立即停止。"
        ),
    ),
    PromptBlockSeed(
        key="boundary.noise_filter",
        label="页面噪声排除",
        description="排除页眉页脚、页码、广告、群号和水印。",
        layer="boundary",
        sort_order=20,
        template="排除页眉、页脚、页码、广告、群号、版权信息和扫描水印。",
    ),
    PromptBlockSeed(
        key="output.mindmap_json",
        label="脑图 JSON Schema",
        description="简单脑图树：根 title + 子 text/children；禁止编辑器内部字段。",
        layer="output",
        sort_order=10,
        template=(
            '顶层格式必须为 {"title":"根节点标题","children":[{"text":"节点文字","children":[]}]}。'
            "根节点用 title；每个子节点必须有非空 text 和数组 children；叶子也必须 children: []。"
            "结构保真：若是单张文字卡或一段连续文字，输出 "
            '{"title":"全文","children":[]}；'
            "若是多节点导图才拆成树，节点文字与来源标签一致。"
            "合理分卡：并列要点拆成并列 children；确有从属/分类关系时再做父子。"
            "禁止输出编辑器内部字段（data、uid、richText、theme、layout 等）。"
            "可选：节点可含 emphasis_marks（数组），每项为 "
            '{"kind":"highlight","text":"原文子串"}，用于标识知识重点（黄色底色）。'
        ),
    ),
    PromptBlockSeed(
        key="quality.json_integrity",
        label="JSON 完整性自检",
        description="输出前检查 JSON、必填字段和有效内容节点。",
        layer="quality",
        sort_order=10,
        template="输出前检查括号、引号和数组完整闭合，并确认至少包含一个有效内容节点。",
    ),
    PromptBlockSeed(
        key="quality.source_grounding",
        label="来源证据自检",
        description="检查生成内容是否都能回溯到输入证据。",
        layer="quality",
        sort_order=20,
        template="输出前逐项检查：每个事实、题目或结论都必须能回溯到输入资料，不得凭常识补写。",
    ),
    *(PromptBlockSeed(**seed) for seed in AI_SPLIT_BLOCK_SEEDS),
)


PROMPT_SCENE_BINDINGS = {
    "ai_prompt_import_image_mindmap": "vision_image_mindmap",
    "ai_prompt_import_image_text": "vision_image_text",
    "ai_prompt_import_document_mindmap": "vision_batch_mindmap",
    "ai_prompt_import_ocr_mindmap_format": "mindmap_ocr_formatter",
    "ai_prompt_mindmap_ai_split_system": "ai_split",
    "ai_prompt_peg_association": "peg_association_suggestions",
    "ai_prompt_ai_learning_workbench": "review_ai_learning",
    "ai_prompt_batch_palace_generation": "batch_palace_generation",
    "ai_prompt_batch_quiz_generation": "batch_quiz_generation",
    "ai_prompt_palace_quiz_generate": "quiz_image_generation",
    "ai_prompt_palace_quiz_short_answer_feedback": "quiz_short_answer_feedback",
    "ai_prompt_palace_quiz_group_by_mini_palace": "quiz_mini_palace_grouping",
    "ai_prompt_palace_quiz_node_binding": "quiz_node_binding",
    "ai_prompt_palace_quiz_classify_existing_to_mini_palace": "quiz_mini_palace_grouping_existing",
    "ai_prompt_palace_quiz_text_formatting": "quiz_text_generation",
    "ai_prompt_palace_quiz_review_mindmap": "quiz_review_mindmap_generation",
    "ai_prompt_palace_quiz_source_pair_transcription": "quiz_source_pair_transcription",
    "ai_prompt_english_reading_generate": "english_reading",
    "ai_prompt_english_reading_word_explain": "english_reading",
    "ai_prompt_english_reading_sentence_explain": "english_reading",
    "ai_prompt_english_reading_target_article": "english_reading",
    "ai_prompt_english_translation_batch": "translation_course_batch",
    "ai_prompt_english_translation_single": "translation_reading_sentence",
}

# Prompt definitions map to the scene that composes their runtime instructions.
SCENE_CATEGORY_BY_KEY: dict[str, str] = {
    "ai_split": "脑图分卡",
    "vision_image_mindmap": "脑图导入",
    "vision_batch_mindmap": "脑图导入",
    "mindmap_ocr_formatter": "OCR 与整理",
    "vision_image_text": "OCR 与整理",
    "peg_association_suggestions": "记忆与复习",
    "review_ai_learning": "记忆与复习",
    "batch_palace_generation": "批量生成",
    "batch_quiz_generation": "批量生成",
    "quiz_image_generation": "做题",
    "quiz_text_generation": "做题",
    "quiz_review_mindmap_generation": "做题",
    "quiz_short_answer_feedback": "做题",
    "quiz_mini_palace_grouping": "做题",
    "quiz_mini_palace_grouping_existing": "做题",
    "quiz_node_binding": "做题",
    "quiz_source_pair_transcription": "做题",
    "english_reading": "英语",
    "translation_course_batch": "英语",
    "translation_reading_sentence": "英语",
}

SCENE_PROMPT_BINDINGS = {scene: prompt for prompt, scene in PROMPT_SCENE_BINDINGS.items()}

_TRANSLATION_BATCH_DEF = PROMPT_DEFINITIONS.get("ai_prompt_english_translation_batch")

BUILTIN_SCENES: dict[str, PromptSceneSeed] = {
    "quiz_remediation": PromptSceneSeed(
        scene_key="quiz_remediation",
        prompt_key="ai_prompt_quiz_remediation",
        block_keys=("quality.source_grounding",),
        scene_instruction="严格依据本次素材按协议生成结果，只输出单个合法 JSON 对象或数组。题量、题型与输出字段以用户提供的攻坚包或预习包为准。",
        recommended_block_keys=("quality.source_grounding",),
        label="错题自动补漏",
        description="按宫殿生成临时补漏题。",
        category="做题",
    ),
    "peg_association_suggestions": PromptSceneSeed(
        scene_key="peg_association_suggestions",
        prompt_key="ai_prompt_peg_association",
        block_keys=("role.strict_json", "content.semantic_preservation", "quality.source_grounding"),
        scene_instruction=PROMPT_DEFINITIONS["ai_prompt_peg_association"].default_template,
        recommended_block_keys=("quality.source_grounding",),
        label="记忆桩联想建议",
        description="为知识点生成可挂载到记忆桩的联想建议。",
        category="记忆与复习",
    ),
    **(
        {
            "translation_course_batch": PromptSceneSeed(
                scene_key="translation_course_batch",
                prompt_key="ai_prompt_english_translation_batch",
                block_keys=(),
                scene_instruction=_TRANSLATION_BATCH_DEF.default_template,
                recommended_block_keys=(),
                label=_TRANSLATION_BATCH_DEF.label,
                description=_TRANSLATION_BATCH_DEF.description,
                category="英语",
            )
        }
        if _TRANSLATION_BATCH_DEF is not None
        else {}
    ),
    "asr_course_transcription": PromptSceneSeed(
        scene_key="asr_course_transcription",
        prompt_key="ai_prompt_asr_course_transcription",
        block_keys=(),
        scene_instruction="英语课程音频转写使用 ASR 模型，不额外拼接文本提示词。",
        label="英语课程音频转写",
        description="把课程音视频转成带时间轴的英文句子。",
        category="英语",
    ),
}


def block_applicable_scene_keys(block_key: str) -> list[str]:
    """Scenes that ship this block in their modular default combination."""
    scenes = [
        seed.scene_key
        for seed in BUILTIN_SCENES.values()
        if block_key in seed.block_keys or block_key in seed.recommended_block_keys
    ]
    return sorted(set(scenes))
