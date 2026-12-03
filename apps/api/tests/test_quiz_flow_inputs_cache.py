"""刷题流输入：单元标题去掉富文本标记；导图树按内容缓存，改了导图立刻重解析。"""

from __future__ import annotations

import json

from memory_anki.modules.study.application import quiz_flow_inputs as inputs


def _doc(root_text: str, child_text: str) -> str:
    return json.dumps(
        {
            "root": {
                "data": {"text": root_text, "uid": "root"},
                "children": [{"data": {"text": child_text, "uid": "c1"}, "children": []}],
            }
        },
        ensure_ascii=False,
    )


def test_unit_titles_are_plain_one_line_text() -> None:
    assert inputs.plain_title("<p>古风时期（1100-800&nbsp;&nbsp;）</p>") == "古风时期（1100-800 ）"
    assert inputs.plain_title('<div>~<span data-emphasis="1">重点</span></div>') == "~重点"
    assert inputs.plain_title("  普通\n标题 ") == "普通 标题"
    assert inputs.plain_title("") == ""


def test_parsed_tree_is_reused_until_the_mind_map_changes() -> None:
    inputs._TREE_CACHE.clear()
    first_tree, first_texts = inputs._parsed_tree(1, _doc("宫殿", "旧分支"))
    again_tree, _ = inputs._parsed_tree(1, _doc("宫殿", "旧分支"))
    assert again_tree is first_tree  # 内容没变：不再重新解析
    assert first_texts["c1"] == "旧分支"

    edited_tree, edited_texts = inputs._parsed_tree(1, _doc("宫殿", "新分支"))
    assert edited_tree is not first_tree
    assert edited_texts["c1"] == "新分支"
    assert edited_tree.parents == {"c1": "root"}
