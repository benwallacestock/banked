import pytest

from banked_train.classes import CLASS_NAMES, card_from_token
from banked_train.hands import load_labels, parse_labels


def test_class_list_matches_docs():
    # docs/classes.md: the order is fixed and the index is the class id.
    assert len(CLASS_NAMES) == 23
    assert CLASS_NAMES[:13] == tuple(f"n{i}" for i in range(13))
    assert CLASS_NAMES[13:] == (
        "plus2", "plus4", "plus6", "plus8", "plus10", "x2",
        "freeze", "flip_three", "second_chance", "back",
    )


@pytest.mark.parametrize(
    "token, card",
    [
        ("7", "n7"), ("0", "n0"), ("12", "n12"), ("n7", "n7"), ("N12", "n12"),
        ("+4", "plus4"), ("plus10", "plus10"), ("x2", "x2"), ("X2", "x2"), ("×2", "x2"),
        ("freeze", "freeze"), ("frz", "freeze"),
        ("flip3", "flip_three"), ("flip-three", "flip_three"), ("FLIP_THREE", "flip_three"),
        ("2nd", "second_chance"), ("second-chance", "second_chance"),
        ("back", "back"),
    ],
)
def test_card_tokens(token, card):
    assert card_from_token(token) == card


@pytest.mark.parametrize("token", ["13", "-1", "07", "+3", "+12", "x3", "seven", ""])
def test_bad_card_tokens(token):
    with pytest.raises(ValueError):
        card_from_token(token)


def test_parse_space_separated_cards_with_header_and_comments():
    text = (
        "photo,layout,cards\n"
        "# first table\n"
        "\n"
        "IMG_1.jpg,spread,3 7 12 +4 x2\n"
        "IMG_2.jpg , Overlapped , 0 5 9 freeze\n"
    )
    a, b = parse_labels(text)
    assert (a.photo, a.layout, a.line) == ("IMG_1.jpg", "spread", 4)
    assert a.cards == {"n3", "n7", "n12", "plus4", "x2"}
    assert (b.photo, b.layout) == ("IMG_2.jpg", "overlapped")
    assert b.cards == {"n0", "n5", "n9", "freeze"}


def test_parse_comma_separated_cards_without_header():
    (a,) = parse_labels("IMG_1.jpg,overlap,1,2,3,flip3,back\n")
    assert a.layout == "overlapped"
    assert a.cards == {"n1", "n2", "n3", "flip_three", "back"}


def test_mixed_cells_and_quoted_field():
    (a,) = parse_labels('IMG_1.jpg,spread,"1 2",3 +6\n')
    assert a.cards == {"n1", "n2", "n3", "plus6"}


def test_empty_hand():
    a, b = parse_labels("a.jpg,spread,-\nb.jpg,spread\n")
    assert a.cards == frozenset() and b.cards == frozenset()


def test_repeated_action_cards_collapse():
    (a,) = parse_labels("a.jpg,spread,4 freeze freeze\n")
    assert a.cards == {"n4", "freeze"}


def test_all_errors_reported_with_line_numbers():
    text = (
        "photo,layout,cards\n"
        "a.jpg,spread,3 13\n"
        "b.jpg,fanned,3\n"
        "c.jpg,spread,5 5\n"
        "a.jpg,spread,1\n"
        "d.jpg\n"
    )
    with pytest.raises(ValueError) as e:
        parse_labels(text, source="labels.csv")
    msg = str(e.value)
    assert "labels.csv:2: unknown card '13'" in msg
    assert "labels.csv:3: layout 'fanned'" in msg
    assert "labels.csv:4: n5 listed twice" in msg
    assert "labels.csv:5: a.jpg already labelled on line 2" in msg
    assert "labels.csv:6: expected photo,layout,cards" in msg


def test_no_hands_is_an_error():
    with pytest.raises(ValueError, match="no hands"):
        parse_labels("photo,layout,cards\n# nothing yet\n")


def test_load_labels_strips_bom(tmp_path):
    p = tmp_path / "labels.csv"
    p.write_bytes("﻿photo,layout,cards\nIMG_1.jpg,spread,1 2\n".encode())
    (a,) = load_labels(p)
    assert a.photo == "IMG_1.jpg"
