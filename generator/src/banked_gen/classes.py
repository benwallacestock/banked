"""The 23 card classes, in the fixed order of docs/classes.md. The index is the class id."""

CLASS_NAMES: list[str] = [
    *(f"n{i}" for i in range(13)),
    "plus2",
    "plus4",
    "plus6",
    "plus8",
    "plus10",
    "x2",
    "freeze",
    "flip_three",
    "second_chance",
    "back",
]

NUMBER_IDS: tuple[int, ...] = tuple(range(13))
PLUS_IDS: tuple[int, ...] = (13, 14, 15, 16, 17)
X2_ID = 18
MODIFIER_IDS: tuple[int, ...] = (*PLUS_IDS, X2_ID)
ACTION_IDS: tuple[int, ...] = (19, 20, 21)
BACK_ID = 22
FACE_IDS: tuple[int, ...] = tuple(range(22))


def kind(class_id: int) -> str:
    if class_id in NUMBER_IDS:
        return "number"
    if class_id in PLUS_IDS:
        return "plus"
    if class_id == X2_ID:
        return "x2"
    if class_id in ACTION_IDS:
        return "action"
    if class_id == BACK_ID:
        return "back"
    raise ValueError(f"unknown class id {class_id}")
