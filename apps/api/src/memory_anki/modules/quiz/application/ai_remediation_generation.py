"""Stateless, bounded AI generation; the client owns round/palace grouping.

Relays are tried in order: when one fails (network, HTTP error, empty reply)
the next one gets the same prompt. Every attempt lands in the call log.
"""
from __future__ import annotations

import time
from collections.abc import Callable
from typing import Any

from memory_anki.infrastructure.llm import (
    OpenAICompatibleChatConfig,
    build_openai_reasoning_payload,
    call_chat_completion_text,
    call_gemini_text,
    is_unsupported_param_error,
    strip_reasoning_params,
    supports_temperature_for_model,
)
from memory_anki.platform.application import (
    AiAllRelaysFailed,
    AiRuntimeProvider,
    ResolvedAiRuntime,
    record_call,
    relay_label,
    runtime_chain,
)

INSTRUCTIONS = (
    "你是教育部考试中心级别的考研真题命题专家（精通 311/333 教育学、考研政治及各专业课命题）。\n"
    "命题唯一标准：把你的题混进历年真题卷里，资深辅导名师也分辨不出哪道是 AI 出的；学生必须真正理解考点才能选对，靠语感或技巧蒙对算失败。\n"
    "\n"
    "【一、彻底根除 AI 出题七大病灶（一票否决，犯一条即重写或删掉）】\n"
    "1. 禁「元评论套壳」：严禁编造「某研究者整理/梳理……对其处理/评价最恰当的是」「编写专题索引时，归档有误的是」「某论述认为……最恰当的修正是」这类假学术套壳题！真题直接考知识本体、经典引文、真实情境或概念辨析。\n"
    "2. 禁「辩证万能送分句」：严禁出现「应区分 X 与 Y」「是否 A 与是否 B 应分别考察」「不能将两者混为一谈」「兼顾……与……」「全面而科学地……」这类不背书也能靠语感秒选的正确废话。\n"
    "3. 禁「异类选项泄密」：四个选项在【语法结构、主语类别、抽象层级、判断维度】上必须 100% 同构（全是人名、全是著作、全是同句式「前者……后者……」、或全是同一维度的特征/措施），绝不出现 3 项一类、1 项异类。\n"
    "4. 禁「机械 2×2 凑选项」：严禁只拿两个概念玩「甲甲 / 乙乙 / 甲乙 / 乙甲」或「甲对乙错 / 甲错乙对」凑 4 个选项；四个选项必须各有独立的知识含量（如 4 个同级兄弟概念，或 4 个不同维度的对称对比）。\n"
    "5. 禁「题干或否定项泄题」：情境题/引文题绝不在题干里直接把核心术语原词喂给考生；否定题（「不属于甲的是」）的选项里绝不直接写出乙的名字自爆答案。\n"
    "6. 禁「一眼假极端项」：绝不用「全部/绝对/完全取代/从来不/唯一」造假，也不出「以上都对 / 以上都不对 / 均可」。\n"
    "7. 禁「跑偏与重复」：每道新题必须直接检验学习者误选暴露出的那个考点或概念边界；不照抄或微调原题与已有题目；同一次输出的新题考点或问法两两不同；不延续其他宫殿上下文。\n"
    "\n"
    "【二、真题级干扰项构造法（真话错位）】\n"
    "每个干扰项都必须是本学科里真实成立的知识表述，只是在当前题干限定下不成立：\n"
    "- 同级主语移花接木：把导图兄弟节点、同代人物、对立流派的真实主张/代表作/机构安到当前主语头上；\n"
    "- 多维度对称对调：比较题（甲与乙的异同）用 4 个不同维度的对称短句「前者 X，后者 Y」，干扰项把真实特征前后颠倒；\n"
    "- 限定词/帽子错配：保留真实内容，只在「地位帽子」（根本/基础/前提/核心/最早规定/首次实施/开端）或「时期边界」上错开一格；\n"
    "- 因果/条件/维度滑移：把「途径/背景」混进「条件」，把「措施」混进「目的」，把「A时期」混进「B时期」。\n"
    "\n"
    "【三、学科化考法适配与多点题底线】\n"
    "- 教育史：时期限定排除、双人/双学制多维对比、原著引文或章程条文识别、高频帽子辨析。\n"
    "- 教育学原理/心理学：真实教学行为或心理实验微场景（不点破术语名）、相近流派/策略/规律边界辨析。\n"
    "- 考研政治：精准帽子对应、经典文献与历史时期配对、生活/时政材料哲理映射、多选题强干扰（说法本身正确但与题干无关）。\n"
    "- 研究方法/专业课：研究设计缺陷诊断、方法适用条件匹配、变量与效度辨析。\n"
    "- 多点交互题：`statement_set` 错句须是真实高频混淆；`matching` 左右列禁字面重合送分；`cloze_choice` 干扰词卡与正解词性/字数/层级完全一致；`categorization` 条目同维度；`ordering` 题干不剧透先后。\n"
    "\n"
    "【四、长度、位置、格式与逐项解析】\n"
    "- 选项字数自然齐平（最长与最短差 ≤ 20%），绝不让正确答案因堆砌限定词变成最长项；正确选项在 A/B/C/D 间随机分散；选项正文不写 A/B/C/D 字母；单选恰好 1 个答案，多选题干末尾标「（多选）」且 `answer` 用数组（如 `[\"A\",\"C\"]`）。\n"
    "- 严格依据素材与导图事实，不编造人物、年代、著作或出处；只返回单个合法 JSON 对象或数组，不输出寒暄、解释或 Markdown 代码围栏。\n"
    "- `trap`（≤30字）：一句话捅破误选项与正确答案的精准分界线。\n"
    "- `exp`：按「【考点】… 【正解】… 【排错】…」逐一指出每个干扰项错在把谁的什么安错了位置，不重复废话。"
)


def thinking_level(runtime: ResolvedAiRuntime, override: str | None) -> str:
    """The thinking level for this call: an explicit override wins over the saved one."""
    if override in ("off", "low", "medium", "high"):
        return override
    level = getattr(runtime, "effort", None)
    if level in ("low", "medium", "high"):
        return level
    return "medium" if runtime.thinking_enabled else "off"


def _call_once(runtime: ResolvedAiRuntime, *, prompt: str, instructions: str, reasoning_effort: str | None) -> str:
    level = thinking_level(runtime, reasoning_effort)
    if runtime.protocol == "gemini":
        return call_gemini_text(
            base_url=runtime.base_url, api_key=runtime.api_key, model=runtime.model,
            instruction=instructions, prompt=prompt, thinking=level != "off",
            effort=level if level != "off" else None,
        )
    payload = build_openai_reasoning_payload(
        model=runtime.model,
        effort=level,
        base_extra=runtime.extra_payload,
    )
    use_temp = supports_temperature_for_model(runtime.model, default=runtime.supports_temperature)
    config = OpenAICompatibleChatConfig(
        api_key=runtime.api_key, base_url=runtime.base_url, model=runtime.model,
        temperature=0.3 if use_temp else None,
        timeout_seconds=180, max_retries=0,
    )
    messages = [{"role": "system", "content": instructions}, {"role": "user", "content": prompt}]
    try:
        return call_chat_completion_text(
            config=config,
            messages=messages,
            extra_payload=payload or None,
        )
    except Exception as exc:
        if payload and is_unsupported_param_error(exc):
            return call_chat_completion_text(
                config=config,
                messages=messages,
                extra_payload=strip_reasoning_params(payload),
            )
        raise


BLUEPRINT_INSTRUCTIONS = (
    "你是教育部考试中心级别的考研命题专家。正式出题之前，先给学习者一份「命题蓝图」："
    "这次打算考哪几个点、每个点怎么仿照真题设问、干扰项从导图哪个兄弟节点构造。\n"
    "方案要具体到学习者一眼能判断「这个点真能补到我的坑」，而不是「考点一、考点二」这种空话。\n"
    "\n"
    "每个考点必须写清三件事：\n"
    "1. `point`：考哪个具体概念边界，必须点明它和错题误选项之间的精准分歧"
    "（时期先后？主体归属？帽子层级？适用条件？）。\n"
    "2. `ask`：怎么仿照真题设问。写具体真题切入角度（如「给四项清末措施，判哪项不属于壬寅学制」"
    "或「用不点破术语的课堂行为场景，判属于哪种策略」），严禁写「某研究者评价/归档」这类假学术套壳。\n"
    "3. `traps`：三个干扰项分别取自导图哪个兄弟节点，以及用哪种真话错位法"
    "（主语移花接木 / 对称前后对调 / 帽子错配 / 时期或维度滑移），严禁 2×2 机械排列凑项。\n"
    "\n"
    "硬要求：\n"
    "- 每个考点直接对准学习者搞混的那组概念，不要跑到同章无关考点。\n"
    "- 考点之间必须真正不同：把每个考点的 `point` 互相比一遍，凡是换汤不换药的删掉一个，宁可给 2 个真不同的点，不要 3 个同质点。\n"
    "- `point` 和 `ask` 各不超过 40 字，`traps` 每条不超过 28 字；考点数量通常 2~4 个，不凑数。\n"
    "- 只返回单个合法 JSON 对象，不输出寒暄、解释或 Markdown 代码围栏。"
)


def clean_route(raw: object) -> dict[str, str] | None:
    """每次生成前用户在弹窗里选定的线路（供应商 + 密钥 + 模型）；格式不对就当没选，用默认线路。"""
    if not isinstance(raw, dict):
        return None
    route = {key: str(raw.get(key) or "").strip() for key in ("provider_id", "key_id", "model")}
    return route if all(route.values()) else None


def generate_remediation(
    provider: AiRuntimeProvider, *, prompt: str,
    reasoning_effort: str | None = None,
    release_db: Callable[[], None] | None = None,
    scene: str = "remediation",
    label: str = "",
    route: dict[str, Any] | None = None,
) -> str:
    if not prompt.strip() or len(prompt) > 120_000:
        raise ValueError("攻坚素材不能为空，且每个宫殿不能超过 120000 字符；请缩小素材范围。")
    if reasoning_effort not in {None, "off", "low", "medium", "high"}:
        raise ValueError("不支持的思考强度。")
    chain = runtime_chain(provider, route=clean_route(route))
    if release_db is not None:
        release_db()
    errors: list[tuple[str, BaseException]] = []
    for attempt, runtime in enumerate(chain, start=1):
        instructions = INSTRUCTIONS
        if runtime.prompt_override:
            instructions += "\n" + runtime.prompt_override
        level = thinking_level(runtime, reasoning_effort)
        started = time.monotonic()
        try:
            text = _call_once(runtime, prompt=prompt, instructions=instructions, reasoning_effort=reasoning_effort)
            if not str(text or "").strip():
                raise ValueError("模型返回了空内容")
        except Exception as exc:  # noqa: BLE001 - try the next relay, report all at the end
            errors.append((relay_label(runtime), exc))
            record_call(
                provider, scene=scene, label=label, relay=relay_label(runtime), model=runtime.model,
                effort=level, ok=False, latency_ms=int((time.monotonic() - started) * 1000), error=str(exc),
                prompt_chars=len(prompt), attempt=attempt,
            )
            continue
        record_call(
            provider, scene=scene, label=label, relay=relay_label(runtime), model=runtime.model,
            effort=level, ok=True, latency_ms=int((time.monotonic() - started) * 1000),
            prompt_chars=len(prompt), reply_chars=len(text), attempt=attempt,
        )
        return text
    if len(errors) == 1:
        raise errors[0][1]
    raise AiAllRelaysFailed(errors)


def generate_blueprint(
    provider: AiRuntimeProvider, *, prompt: str,
    reasoning_effort: str | None = None,
    release_db: Callable[[], None] | None = None,
    route: dict[str, Any] | None = None,
) -> str:
    """出题前先给一份命题蓝图：考哪几个点、怎么问、干扰项从哪来。

    和正式出题用的是同一套线路与容错，只是系统提示换成「只出方案、不出题」。
    """
    if not prompt.strip() or len(prompt) > 120_000:
        raise ValueError("蓝图素材不能为空，且不能超过 120000 字符；请缩小素材范围。")
    if reasoning_effort not in {None, "off", "low", "medium", "high"}:
        raise ValueError("不支持的思考强度。")
    chain = runtime_chain(provider, route=clean_route(route))
    if release_db is not None:
        release_db()
    errors: list[tuple[str, BaseException]] = []
    for attempt, runtime in enumerate(chain, start=1):
        level = thinking_level(runtime, reasoning_effort)
        started = time.monotonic()
        try:
            text = _call_once(
                runtime, prompt=prompt, instructions=BLUEPRINT_INSTRUCTIONS, reasoning_effort=reasoning_effort
            )
            if not str(text or "").strip():
                raise ValueError("模型返回了空内容")
        except Exception as exc:  # noqa: BLE001 - try the next relay, report all at the end
            errors.append((relay_label(runtime), exc))
            record_call(
                provider, scene="blueprint", label="", relay=relay_label(runtime), model=runtime.model,
                effort=level, ok=False, latency_ms=int((time.monotonic() - started) * 1000), error=str(exc),
                prompt_chars=len(prompt), attempt=attempt,
            )
            continue
        record_call(
            provider, scene="blueprint", label="", relay=relay_label(runtime), model=runtime.model,
            effort=level, ok=True, latency_ms=int((time.monotonic() - started) * 1000),
            prompt_chars=len(prompt), reply_chars=len(text), attempt=attempt,
        )
        return text
    if len(errors) == 1:
        raise errors[0][1]
    raise AiAllRelaysFailed(errors)
