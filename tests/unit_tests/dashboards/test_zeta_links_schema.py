# Licensed to the Apache Software Foundation (ASF) under one
# or more contributor license agreements.  See the NOTICE file
# distributed with this work for additional information
# regarding copyright ownership.  The ASF licenses this file
# to you under the Apache License, Version 2.0 (the
# "License"); you may not use this file except in compliance
# with the License.  You may obtain a copy of the License at
#
#   http://www.apache.org/licenses/LICENSE-2.0
#
# Unless required by applicable law or agreed to in writing,
# software distributed under the License is distributed on an
# "AS IS" BASIS, WITHOUT WARRANTIES OR CONDITIONS OF ANY
# KIND, either express or implied.  See the License for the
# specific language governing permissions and limitations
# under the License.
# Added by ZetaIQ: zeta_links, the dashboard links kept in a dashboard's metadata.
import pytest
from marshmallow import ValidationError

from superset.dashboards.schemas import DashboardJSONMetadataSchema as S

OK = {
    "id": "ZETA_LINK-a1",
    "title": "Robot views",
    "group": {"kind": "tags", "tags": ["robots"]},
    "dropdown": True,
    "new_tab": False,
}


def test_accepts_valid_links() -> None:
    assert S().load({"zeta_links": [OK]})["zeta_links"] == [OK]


@pytest.mark.parametrize(
    "group",
    [
        {"kind": "folder", "folder": "@self", "subfolders": True},
        {"kind": "folder", "folder": "Fleet/Robots", "subfolders": False},
        {
            "kind": "pick",
            "dashboards": [
                "4c1a0000-0000-4000-8000-000000000001",
                "9E2B0000-0000-4000-8000-000000000002",
            ],
        },
    ],
)
def test_accepts_each_group_kind(group: dict) -> None:
    link = {**OK, "group": group}
    assert S().load({"zeta_links": [link]})["zeta_links"] == [link]


def test_accepts_null_and_empty() -> None:
    assert S().load({"zeta_links": None})["zeta_links"] is None
    assert S().load({"zeta_links": []})["zeta_links"] == []


@pytest.mark.parametrize(
    "bad",
    [
        {**OK, "group": {"kind": "url"}},
        {**OK, "title": ""},
        {**OK, "title": "x" * 61},
        {**OK, "id": "bad id"},
        {**OK, "group": {"kind": "pick", "dashboards": ["u"] * 51}},
        {**OK, "group": {"kind": "pick", "dashboards": []}},
        {**OK, "group": {"kind": "pick", "dashboards": ["4c1a"]}},  # not a uuid
        {**OK, "group": {"kind": "tags", "tags": ["t"] * 11}},
        {**OK, "group": {"kind": "tags", "tags": [""]}},
        {**OK, "extra": 1},
        {**OK, "group": {"kind": "folder", "folder": "", "subfolders": True}},
        {**OK, "group": {"kind": "tags", "tags": ["t"], "dashboards": ["u"]}},
    ],
)
def test_rejects_bad_links(bad: dict) -> None:
    with pytest.raises(ValidationError):
        S().load({"zeta_links": [bad]})


def test_rejects_more_than_20_links() -> None:
    with pytest.raises(ValidationError):
        S().load({"zeta_links": [{**OK, "id": f"ZETA_LINK-{i}"} for i in range(21)]})


def test_refresh_keys_saved_by_the_filter_bar_are_accepted() -> None:
    loaded = S().load({"chart_refresh_intervals": {"12": 30}, "refresh_minimum": 10})
    assert loaded["refresh_minimum"] == 10
