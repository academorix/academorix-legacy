"""Tests for the build box CloudFormation template and its change-set script (ACA-2388). No AWS call, no network.

    python3 -m unittest discover -s infra/build-box/cloudformation -p 'test_*.py' -v

They guard the things that make an update of stack AcademorixBuildBox safe: the AMI is pinned (an SSM parameter would
resolve to a newer image and replace the instance), the instance's launch block device mapping never changes (any
change there replaces the instance), the recorded disk sizes and Cloudflare Tunnel egress rules match the box, and
change-set.sh asks CloudFormation only for what it accepts (UsePreviousValue only for a key the deployed stack has).

Standard library only: the template is read by the small CloudFormation-aware YAML loader below, and the script runs
against a fake `aws` on PATH that answers from canned data and records every call.
"""

from __future__ import annotations

import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
TEMPLATE = os.path.join(HERE, "build-box.yaml")
SCRIPT = os.path.join(HERE, "change-set.sh")

# The image box 1 runs (instance metadata, 28 Nov 2026). Changing it is a planned rebuild, not an update.
RUNNING_AMI = "ami-0b27c8d40b81d75ef"
# Root disk size the instance was launched with; the deployed stack's RootGb before ACA-2388.
LAUNCH_ROOT_GB = 60

TUNNEL_CIDRS = ("198.41.192.0/24", "198.41.200.0/24")

# Parameters change-set.sh sets itself; every other template parameter is kept or defaulted.
EXPLICIT = ("UbuntuAmi", "DataGb", "RootGb", "RootGbAtLaunch")


class _Tag:
    """A CloudFormation short-form intrinsic, e.g. !Ref X -> _Tag("Ref", "X")."""

    def __init__(self, name: str, value: object) -> None:
        self.name = name
        self.value = value

    def __eq__(self, other: object) -> bool:
        return isinstance(other, _Tag) and (self.name, self.value) == (other.name, other.value)

    def __hash__(self) -> int:
        return hash((self.name, repr(self.value)))

    def __repr__(self) -> str:
        return f"!{self.name} {self.value!r}"


class _CfnYaml:
    """The YAML a CloudFormation template uses, enough for build-box.yaml: block mappings and sequences, flow
    collections, plain / quoted scalars, literal and folded block scalars, comments and short-form tags (!Ref, !Sub,
    !GetAtt, !If, ...). A tagged scalar stays a string, as with PyYAML's construct_scalar."""

    _INT = re.compile(r"^[-+]?[0-9]+$")
    _BLOCK = ("|", "|-", "|+", ">", ">-", ">+")

    def __init__(self, text: str) -> None:
        self.lines = text.splitlines()
        self.i = 0

    # -- lines -----------------------------------------------------------------------------------------------------
    @staticmethod
    def _strip_comment(s: str) -> str:
        quote = ""
        for n, c in enumerate(s):
            if quote:
                if c == quote:
                    quote = ""
            elif c in "\"'" and (n == 0 or s[n - 1] in " \t[{,:"):
                quote = c
            elif c == "#" and (n == 0 or s[n - 1] in " \t"):
                return s[:n].rstrip()
        return s.rstrip()

    def _peek(self) -> tuple[int, str] | None:
        """The next significant line as (indent, content without comment); blank and comment lines are skipped."""
        while self.i < len(self.lines):
            raw = self.lines[self.i]
            content = self._strip_comment(raw.strip())
            if content:
                return len(raw) - len(raw.lstrip(" ")), content
            self.i += 1
        return None

    # -- scalars ---------------------------------------------------------------------------------------------------
    @classmethod
    def _plain(cls, text: str) -> object:
        t = text.strip()
        if t in ("true", "True"):
            return True
        if t in ("false", "False"):
            return False
        if t in ("null", "Null", "~", ""):
            return None
        if cls._INT.match(t):
            return int(t)
        return t

    @staticmethod
    def _unquote(text: str) -> str:
        if text[0] == '"':
            return json.loads(text)
        return text[1:-1].replace("''", "'")

    @staticmethod
    def _split_key(content: str) -> tuple[str, str] | None:
        """'key: rest' -> (key, rest); None when the text is not a mapping entry (a colon must end or precede space)."""
        quote = ""
        for n, c in enumerate(content):
            if quote:
                if c == quote:
                    quote = ""
            elif c in "\"'" and n == 0:
                quote = c
            elif c == ":" and (n + 1 == len(content) or content[n + 1] in " \t"):
                key = content[:n].strip()
                if key[:1] in "\"'":
                    key = _CfnYaml._unquote(key)
                return key, content[n + 1 :].strip()
        return None

    # -- flow collections ------------------------------------------------------------------------------------------
    def _flow(self, s: str, pos: int, raw: bool = False) -> tuple[object, int]:
        while pos < len(s) and s[pos] in " \t":
            pos += 1
        c = s[pos]
        if c == "!":
            end = pos
            while end < len(s) and s[end] not in " \t,[]{}":
                end += 1
            name = s[pos + 1 : end]
            while end < len(s) and s[end] in " \t":
                end += 1
            if end >= len(s) or s[end] in ",]}":
                return _Tag(name, ""), end
            value, end = self._flow(s, end, raw=True)
            return _Tag(name, value), end
        if c == "{":
            out: dict = {}
            pos += 1
            while True:
                while s[pos] in " \t,":
                    pos += 1
                if s[pos] == "}":
                    return out, pos + 1
                key, pos, _ = self._flow_scalar(s, pos, key=True)
                while s[pos] in " \t":
                    pos += 1
                if s[pos] != ":":
                    raise ValueError(f"flow mapping without ':' in {s!r}")
                pos += 1
                while s[pos] in " \t":
                    pos += 1
                if s[pos] in ",}":
                    out[key] = None
                else:
                    out[key], pos = self._flow(s, pos)
        if c == "[":
            items: list = []
            pos += 1
            while True:
                while s[pos] in " \t,":
                    pos += 1
                if s[pos] == "]":
                    return items, pos + 1
                item, pos = self._flow(s, pos)
                items.append(item)
        value, pos, quoted = self._flow_scalar(s, pos)
        return (value if raw or quoted else self._plain(value)), pos

    def _flow_scalar(self, s: str, pos: int, key: bool = False) -> tuple[str, int, bool]:
        """A quoted or plain scalar in a flow collection: (text, position after it, whether it was quoted)."""
        if s[pos] in "\"'":
            q = s[pos]
            end = pos + 1
            while True:
                if s[end] == "\\" and q == '"':
                    end += 2
                    continue
                if s[end] == q:
                    if q == "'" and end + 1 < len(s) and s[end + 1] == "'":
                        end += 2
                        continue
                    break
                end += 1
            return self._unquote(s[pos : end + 1]), end + 1, True
        end = pos
        while end < len(s) and s[end] not in ",]}":
            if s[end] == ":" and (key or end + 1 == len(s) or s[end + 1] in " \t"):
                break
            end += 1
        return s[pos:end].strip(), end, False

    def _inline(self, text: str, raw: bool = False) -> object:
        if text[0] in "[{" or text[0] == "!":
            value, end = self._flow(text, 0, raw=raw)
            if text[end:].strip():
                raise ValueError(f"trailing text after a flow node: {text!r}")
            return value
        if text[0] in "\"'":
            return self._unquote(text)
        return text if raw else self._plain(text)

    # -- block structure -------------------------------------------------------------------------------------------
    def _block_scalar(self, style: str, parent: int) -> str:
        body: list[str] = []
        indent = None
        while self.i < len(self.lines):
            raw = self.lines[self.i]
            if raw.strip():
                ind = len(raw) - len(raw.lstrip(" "))
                if ind <= parent:
                    break
                if indent is None:
                    indent = ind
                body.append(raw[indent:])
            else:
                body.append("")
            self.i += 1
        while body and not body[-1]:
            body.pop()
        if style[0] == "|":
            text = "\n".join(body)
        else:
            text = ""
            for line in body:
                if not line:
                    text += "\n"
                elif text and not text.endswith("\n"):
                    text += " " + line
                else:
                    text += line
        return text if style.endswith("-") else text + "\n"

    def _value(self, rest: str, indent: int) -> object:
        """The value after 'key:' (or '- ') on a line at `indent`; it may continue on the lines below."""
        if rest == "":
            nxt = self._peek()
            if nxt is None:
                return None
            if nxt[0] > indent:
                return self._block(nxt[0])
            if nxt[0] == indent and (nxt[1] == "-" or nxt[1].startswith("- ")):
                return self._sequence(indent)
            return None
        if rest.startswith("!"):
            name, _, tail = rest[1:].partition(" ")
            tail = tail.strip()
            if tail == "":
                return _Tag(name, self._value("", indent))
            if tail in self._BLOCK:
                return _Tag(name, self._block_scalar(tail, indent))
            return _Tag(name, self._inline(tail, raw=True))
        if rest in self._BLOCK:
            return self._block_scalar(rest, indent)
        return self._inline(rest)

    def _block(self, indent: int) -> object:
        nxt = self._peek()
        if nxt is not None and (nxt[1] == "-" or nxt[1].startswith("- ")):
            return self._sequence(indent)
        return self._mapping(indent)

    def _mapping(self, indent: int, out: dict | None = None) -> dict:
        out = {} if out is None else out
        while True:
            nxt = self._peek()
            if nxt is None or nxt[0] < indent:
                return out
            ind, content = nxt
            if ind > indent or content == "-" or content.startswith("- "):
                if ind == indent:
                    return out
                raise ValueError(f"line {self.i + 1}: unexpected indent")
            entry = self._split_key(content)
            if entry is None:
                raise ValueError(f"line {self.i + 1}: expected 'key: value', got {content!r}")
            self.i += 1
            key, rest = entry
            if key in out:
                raise ValueError(f"line {self.i}: duplicate key {key!r}")
            out[key] = self._value(rest, indent)

    def _sequence(self, indent: int) -> list:
        items: list = []
        while True:
            nxt = self._peek()
            if nxt is None or nxt[0] != indent or not (nxt[1] == "-" or nxt[1].startswith("- ")):
                return items
            content = nxt[1]
            self.i += 1
            rest = content[1:].lstrip()
            inner = indent + len(content) - len(rest)
            entry = self._split_key(rest) if rest and rest[0] not in "[{!\"'" else None
            if entry is not None and rest not in self._BLOCK:
                key, value = entry
                item = {key: self._value(value, inner)}
                items.append(self._mapping(inner, item))
            else:
                items.append(self._value(rest, indent))

    def load(self) -> object:
        nxt = self._peek()
        if nxt is None:
            return None
        value = self._block(nxt[0])
        if self._peek() is not None:
            raise ValueError(f"line {self.i + 1}: unparsed text")
        return value


def _load_text(text: str) -> object:
    return _CfnYaml(text).load()


def _load(path: str) -> dict:
    with open(path, encoding="utf-8") as fh:
        doc = _load_text(fh.read())
    if not isinstance(doc, dict):
        raise ValueError(f"{path}: not a mapping")
    return doc


def ref(name: str) -> _Tag:
    return _Tag("Ref", name)


class LoaderTest(unittest.TestCase):
    """The loader itself, on the shapes build-box.yaml uses."""

    def test_tags_flow_and_scalars(self) -> None:
        doc = _load_text(
            "A: !Ref Vpc  # comment\n"
            'B: !Select [0, !GetAZs ""]\n'
            "C: { IpProtocol: tcp, FromPort: 7844, CidrIp: 198.41.192.0/24, Description: \"HTTPS: a, b\" }\n"
            'D: "03:00"\n'
            "E: !GetAtt SnapshotRole.Arn\n"
            "F: [!Ref Sg]\n"
            "G: arn:aws:iam::aws:policy/X\n"
            "H: { Ebs: { VolumeSize: !Ref R, Encrypted: true } }\n"
            'I: !Sub "arn:aws:ec2:*:${AWS::AccountId}:instance/*"\n'
        )
        self.assertEqual(doc["A"], ref("Vpc"))
        self.assertEqual(doc["B"], _Tag("Select", [0, _Tag("GetAZs", "")]))
        self.assertEqual(
            doc["C"],
            {"IpProtocol": "tcp", "FromPort": 7844, "CidrIp": "198.41.192.0/24", "Description": "HTTPS: a, b"},
        )
        self.assertEqual(doc["D"], "03:00")
        self.assertEqual(doc["E"], _Tag("GetAtt", "SnapshotRole.Arn"))
        self.assertEqual(doc["F"], [ref("Sg")])
        self.assertEqual(doc["G"], "arn:aws:iam::aws:policy/X")
        self.assertEqual(doc["H"], {"Ebs": {"VolumeSize": ref("R"), "Encrypted": True}})
        self.assertEqual(doc["I"], _Tag("Sub", "arn:aws:ec2:*:${AWS::AccountId}:instance/*"))

    def test_block_scalars_sequences_and_nested_if(self) -> None:
        doc = _load_text(
            "Desc: >-\n"
            "  one\n"
            "  two\n"
            "UserData:\n"
            "  Fn::Base64: !Sub |\n"
            "    #!/bin/bash\n"
            "    echo '${X}'\n"
            "Policies:\n"
            "  - PolicyName: P\n"
            "    Statement:\n"
            "      - Effect: Deny\n"
            "        Action: !If\n"
            "          - On\n"
            '          - ["a:*"]\n'
            '          - ["a:*", "b:*"]\n'
            "  - !If\n"
            "    - On\n"
            "    - PolicyName: Q\n"
            '    - !Ref "AWS::NoValue"\n'
        )
        self.assertEqual(doc["Desc"], "one two")
        self.assertEqual(doc["UserData"], {"Fn::Base64": _Tag("Sub", "#!/bin/bash\necho '${X}'\n")})
        self.assertEqual(
            doc["Policies"],
            [
                {
                    "PolicyName": "P",
                    "Statement": [{"Effect": "Deny", "Action": _Tag("If", ["On", ["a:*"], ["a:*", "b:*"]])}],
                },
                _Tag("If", ["On", {"PolicyName": "Q"}, ref("AWS::NoValue")]),
            ],
        )

    def test_parameters_match_a_plain_text_scan(self) -> None:
        with open(TEMPLATE, encoding="utf-8") as fh:
            text = fh.read()
        section = text.split("\nParameters:\n", 1)[1].split("\n\n", 1)[0]
        names = re.findall(r"^  ([A-Za-z0-9]+):\s*$", section, flags=re.M)
        self.assertEqual(list(_load(TEMPLATE)["Parameters"]), names)


class TemplateTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.t = _load(TEMPLATE)
        cls.params = cls.t["Parameters"]
        cls.res = cls.t["Resources"]

    def test_ami_is_pinned_to_the_running_image(self) -> None:
        ami = self.params["UbuntuAmi"]
        self.assertEqual(ami["Type"], "AWS::EC2::Image::Id")
        self.assertRegex(ami["Default"], r"^ami-[0-9a-f]{17}$")
        self.assertEqual(ami["Default"], RUNNING_AMI)
        self.assertEqual(self.res["Instance"]["Properties"]["ImageId"], ref("UbuntuAmi"))

    def test_no_parameter_resolves_from_ssm(self) -> None:
        for name, p in self.params.items():
            self.assertNotIn("SSM", p["Type"], f"{name} resolves again on every update")

    def test_data_disk_is_2048_gb_and_retained(self) -> None:
        self.assertEqual(self.params["DataGb"]["Default"], 2048)
        vol = self.res["DataVolume"]
        self.assertEqual(vol["Properties"]["Size"], ref("DataGb"))
        self.assertEqual(vol["DeletionPolicy"], "Retain")
        self.assertEqual(vol["UpdateReplacePolicy"], "Retain")

    def test_root_disk_is_recorded_at_1024_gb(self) -> None:
        self.assertEqual(self.params["RootGb"]["Default"], 1024)
        self.assertEqual(self.t["Outputs"]["RootGb"]["Value"], ref("RootGb"))

    def test_launch_block_device_mapping_never_changes(self) -> None:
        # Any change to BlockDeviceMappings other than DeleteOnTermination replaces the instance, so the root
        # volume size in the mapping stays at the launch value; RootGb must not feed it.
        self.assertEqual(self.params["RootGbAtLaunch"]["Default"], LAUNCH_ROOT_GB)
        mappings = self.res["Instance"]["Properties"]["BlockDeviceMappings"]
        self.assertEqual(len(mappings), 1)
        self.assertEqual(mappings[0]["DeviceName"], "/dev/sda1")
        self.assertEqual(
            mappings[0]["Ebs"],
            {
                "VolumeSize": ref("RootGbAtLaunch"),
                "VolumeType": "gp3",
                "Encrypted": True,
                "DeleteOnTermination": True,
            },
        )

    def test_cloudflare_tunnel_egress_rules(self) -> None:
        egress = self.res["Sg"]["Properties"]["SecurityGroupEgress"]
        rules = {(r["IpProtocol"], r["FromPort"], r["ToPort"], r["CidrIp"]) for r in egress}
        for cidr in TUNNEL_CIDRS:
            for proto in ("tcp", "udp"):
                self.assertIn((proto, 7844, 7844, cidr), rules)
        port_7844 = [r for r in egress if r["FromPort"] == 7844]
        self.assertEqual(len(port_7844), 4, "7844 open only to Cloudflare's two tunnel ranges")
        self.assertEqual({r["CidrIp"] for r in port_7844}, set(TUNNEL_CIDRS))

    def test_no_inbound_rule(self) -> None:
        self.assertNotIn("SecurityGroupIngress", self.res["Sg"]["Properties"])
        types = {r["Type"] for r in self.res.values()}
        self.assertNotIn("AWS::EC2::SecurityGroupIngress", types)

    def test_every_parameter_is_used(self) -> None:
        with open(TEMPLATE, encoding="utf-8") as fh:
            body = fh.read().split("\nConditions:", 1)[1]
        for name in self.params:
            self.assertRegex(body, rf"(!Ref {name}\b|Ref: {name}\b|\$\{{{name}\}})", f"{name} unused")

    def test_testbed_default_keeps_the_box_as_it_runs(self) -> None:
        # AllowTestbed is newer than the deployed stack, so the change set takes its Default: it must keep the
        # testbed off (no TestbedClient policy, ec2:* denied), the role the box runs with today.
        self.assertEqual(self.params["AllowTestbed"]["Default"], "false")
        self.assertEqual(self.t["Conditions"]["TestbedOn"], _Tag("Equals", [ref("AllowTestbed"), "true"]))
        policies = self.res["InstanceRole"]["Properties"]["Policies"]
        deny = policies[0]["PolicyDocument"]["Statement"][0]
        self.assertEqual(deny["Effect"], "Deny")
        when_on, when_off = deny["Action"].value[1], deny["Action"].value[2]
        self.assertIn("ec2:*", when_off)
        self.assertNotIn("ec2:*", when_on)
        self.assertEqual(policies[1].value[0], "TestbedOn")
        self.assertEqual(policies[1].value[2], ref("AWS::NoValue"))

    def test_every_parameter_without_explicit_value_has_a_default(self) -> None:
        # change-set.sh leaves a parameter the stack lacks to its Default; without one the script stops (exit 2).
        for name, p in self.params.items():
            if name not in EXPLICIT:
                self.assertIn("Default", p, f"{name} has no Default")

    def test_dlm_text_uses_only_characters_dlm_accepts(self) -> None:
        policies = [r for r in self.res.values() if r["Type"] == "AWS::DLM::LifecyclePolicy"]
        self.assertTrue(policies, "the template has no AWS::DLM::LifecyclePolicy to check")
        self.assertEqual(dlm_text_problems(self.t), [])


# Data Lifecycle Manager accepts only these characters in a policy Description and a schedule Name (pattern
# [0-9A-Za-z _-]+ in the AWS::DLM::LifecyclePolicy reference and the UpdateLifecyclePolicy API; Description at most
# 500 characters, Name at most 120). CreateChangeSet does not check it; the execute fails and rolls the update back.
DLM_TEXT = re.compile(r"[0-9A-Za-z _-]+")
DLM_MAX = {"Description": 500, "Name": 120}


def dlm_text_problems(template: dict) -> list[str]:
    """Every AWS::DLM::LifecyclePolicy Description and schedule Name DLM would refuse, as 'Resource.Field: text'."""
    problems = []
    for logical, res in template["Resources"].items():
        if res["Type"] != "AWS::DLM::LifecyclePolicy":
            continue
        props = res["Properties"]
        texts = [("Description", "Description", props.get("Description"))]
        for n, schedule in enumerate(props["PolicyDetails"].get("Schedules") or []):
            texts.append((f"Schedules[{n}].Name", "Name", schedule.get("Name")))
        for where, field, text in texts:
            if not isinstance(text, str) or not DLM_TEXT.fullmatch(text) or len(text) > DLM_MAX[field]:
                problems.append(f"{logical}.{where}: {text!r}")
    return problems


class DlmTextCheckTest(unittest.TestCase):
    """The DLM text check itself: it must refuse what DLM refuses, or the template test above proves nothing."""

    @staticmethod
    def policy(description: str, *names: str) -> dict:
        schedules = "".join(f"          - Name: {name}\n            RetainRule: {{ Count: 7 }}\n" for name in names)
        return _load_text(
            "Resources:\n"
            "  Role:\n"
            "    Type: AWS::IAM::Role\n"
            "  Snapshots:\n"
            "    Type: AWS::DLM::LifecyclePolicy\n"
            "    Properties:\n"
            f"      Description: {description}\n"
            "      PolicyDetails:\n"
            "        ResourceTypes: [VOLUME]\n"
            "        Schedules:\n" + schedules
        )

    def test_allowed_text_passes(self) -> None:
        doc = self.policy("Academorix build box data disk every 4 h 12 kept and daily 7 kept", "every-4h", "daily_7")
        self.assertEqual(dlm_text_problems(doc), [])

    def test_brackets_in_the_description_fail(self) -> None:
        doc = self.policy("Academorix build box data disk every 4 h (12 kept) and daily (7 kept)", "daily")
        self.assertEqual(
            dlm_text_problems(doc),
            ["Snapshots.Description: 'Academorix build box data disk every 4 h (12 kept) and daily (7 kept)'"],
        )

    def test_a_comma_in_the_description_fails(self) -> None:
        doc = self.policy("data disk, daily", "daily")
        self.assertEqual(dlm_text_problems(doc), ["Snapshots.Description: 'data disk, daily'"])

    def test_bad_schedule_names_fail(self) -> None:
        doc = self.policy("data disk", "every-4h", "daily (7 kept)", "4h.daily")
        self.assertEqual(
            dlm_text_problems(doc),
            ["Snapshots.Schedules[1].Name: 'daily (7 kept)'", "Snapshots.Schedules[2].Name: '4h.daily'"],
        )

    def test_empty_missing_and_overlong_text_fail(self) -> None:
        doc = self.policy("x" * 501, "y" * 121, "")
        doc["Resources"]["Snapshots"]["Properties"]["PolicyDetails"]["Schedules"].append({"RetainRule": {"Count": 1}})
        self.assertEqual(
            dlm_text_problems(doc),
            [
                f"Snapshots.Description: {'x' * 501!r}",
                f"Snapshots.Schedules[0].Name: {'y' * 121!r}",
                "Snapshots.Schedules[1].Name: None",
                "Snapshots.Schedules[2].Name: None",
            ],
        )

    def test_a_trailing_newline_fails(self) -> None:
        doc = self.policy("data disk", "daily")
        doc["Resources"]["Snapshots"]["Properties"]["Description"] = "data disk\n"
        self.assertEqual(dlm_text_problems(doc), ["Snapshots.Description: 'data disk\\n'"])


# A fake `aws` CLI: answers the calls change-set.sh makes from FAKE_AWS_CONFIG (JSON), appends each argv to
# FAKE_AWS_LOG (one JSON list per line), and refuses create-change-set the way CloudFormation does.
FAKE_AWS = r'''
import json
import os
import re
import sys

ERR = "An error occurred (ValidationError) when calling the CreateChangeSet operation: "
cfg = json.load(open(os.environ["FAKE_AWS_CONFIG"], encoding="utf-8"))
argv = sys.argv[1:]
with open(os.environ["FAKE_AWS_LOG"], "a", encoding="utf-8") as fh:
    fh.write(json.dumps(argv) + "\n")

pos, opts, key = [], {}, None
for a in argv:
    if a.startswith("--"):
        key = a[2:]
        opts[key] = []
    elif key is not None:
        opts[key].append(a)
        if key != "parameters":
            key = None
    else:
        pos.append(a)
query = (opts.get("query") or [""])[0]
service, op = pos[0], pos[1]
stack = cfg["stack_parameters"]
changes = cfg.get("changes", [])


def show(value):
    print("None" if value is None else value)


def fail(message, code=254):
    sys.stderr.write(message + "\n")
    sys.exit(code)


if service == "ec2" and op == "describe-instances":
    show(cfg["instance_ami"])
elif service != "cloudformation":
    fail("fake aws: unexpected call " + " ".join(argv), 99)
elif op == "describe-stacks":
    p = re.fullmatch(r"Stacks\[0\]\.Parameters\[\?ParameterKey=='(\w+)'\]\.ParameterValue \| \[0\]", query)
    o = re.fullmatch(r"Stacks\[0\]\.Outputs\[\?OutputKey=='(\w+)'\]\.OutputValue \| \[0\]", query)
    if query == "Stacks[0].StackStatus":
        show("UPDATE_COMPLETE")
    elif query == "Stacks[0].Parameters[].ParameterKey":
        show("\t".join(stack) if stack else None)
    elif p:
        show(stack.get(p.group(1)))
    elif o:
        show(cfg["outputs"].get(o.group(1)))
    else:
        fail("fake aws: unexpected describe-stacks query " + query, 99)
elif op == "validate-template":
    print("{}")
elif op == "create-change-set":
    template = cfg["template_parameters"]
    passed = []
    for item in opts.get("parameters", []):
        fields = dict(f.split("=", 1) for f in item.split(","))
        passed.append(fields["ParameterKey"])
        if fields.get("UsePreviousValue") == "true" and fields["ParameterKey"] not in stack:
            fail(ERR + "Cannot specify usePreviousValue as true for a parameter key not in the previous template")
    unknown = [k for k in passed if k not in template]
    if unknown:
        fail(ERR + "Parameters: [" + ", ".join(unknown) + "] do not exist in the template")
    if len(set(passed)) != len(passed):
        fail(ERR + "a parameter is passed twice")
    missing = [k for k, has_default in template.items() if not has_default and k not in passed]
    if missing:
        fail(ERR + "Parameters: [" + ", ".join(missing) + "] must have values")
    print(json.dumps({"Id": "arn:aws:cloudformation:eu-west-1:000000000000:changeSet/fake"}))
elif op == "wait":
    sys.exit(255 if cfg.get("status_reason") else 0)
elif op == "describe-change-set":
    if query == "StatusReason":
        show(cfg.get("status_reason"))
    elif query.startswith("Changes[].ResourceChange.{"):
        for c in changes:
            print("|  " + "  |  ".join(str(c.get(k, "")) for k in ("Action", "LogicalResourceId", "Replacement")))
    elif "Action=='Modify'" in query:
        rows = [c for c in changes if c["Action"] == "Modify" and c.get("Replacement") != "False"]
        for c in rows:
            print(c["LogicalResourceId"] + "\t" + c["Replacement"])
    elif "Action=='Remove'" in query:
        removed = [c["LogicalResourceId"] for c in changes if c["Action"] == "Remove"]
        if removed:
            print("\t".join(removed))
    else:
        fail("fake aws: unexpected describe-change-set query " + query, 99)
elif op == "delete-change-set":
    pass
else:
    fail("fake aws: unexpected call " + " ".join(argv), 99)
'''

SAFE_CHANGES = [
    {"Action": "Modify", "LogicalResourceId": "Sg", "Replacement": "False"},
    {"Action": "Modify", "LogicalResourceId": "DataVolume", "Replacement": "False"},
]


def _template_parameters(path: str) -> dict:
    return {name: "Default" in p for name, p in _load(path)["Parameters"].items()}


class ChangeSetScriptTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        with open(SCRIPT, encoding="utf-8") as fh:
            cls.text = fh.read()

    def setUp(self) -> None:
        self.tmp = tempfile.mkdtemp(prefix="change-set-test-")
        self.addCleanup(shutil.rmtree, self.tmp)
        self.bin = os.path.join(self.tmp, "bin")
        os.mkdir(self.bin)
        fake = os.path.join(self.bin, "aws")
        with open(fake, "w", encoding="utf-8") as fh:
            fh.write(f"#!{sys.executable}\n{FAKE_AWS}")
        os.chmod(fake, 0o755)
        # The script reads build-box.yaml next to itself, so each run uses a copy of both.
        self.dir = os.path.join(self.tmp, "cloudformation")
        os.mkdir(self.dir)
        shutil.copy2(SCRIPT, self.dir)
        shutil.copy2(TEMPLATE, self.dir)
        self.template = os.path.join(self.dir, "build-box.yaml")
        self.log = os.path.join(self.tmp, "aws-calls.jsonl")

    # -- helpers -----------------------------------------------------------------------------------------------------
    def stack(self, **overrides: object) -> dict:
        """A deployed stack with every template parameter (case a); overrides set or (with None) drop a key."""
        params = {
            "InstanceType": "m7i.8xlarge",
            "RootGb": "1024",
            "RootGbAtLaunch": str(LAUNCH_ROOT_GB),
            "DataGb": "2048",
            "VpcCidr": "10.77.0.0/24",
            "SnapshotHourUtc": "03:00",
            "AllowTestbed": "false",
            "DataSnapshotId": "",
            "UbuntuAmi": RUNNING_AMI,
        }
        for key, value in overrides.items():
            if value is None:
                params.pop(key, None)
            else:
                params[key] = value
        return params

    def run_script(self, stack: dict, ami: str = RUNNING_AMI, changes: list | None = None, reason: str = "") -> tuple:
        config = {
            "stack_parameters": stack,
            "outputs": {"InstanceId": "i-0fake0000000000000"},
            "instance_ami": ami,
            "template_parameters": _template_parameters(self.template),
            "changes": SAFE_CHANGES if changes is None else changes,
            "status_reason": reason,
        }
        cfg = os.path.join(self.tmp, "aws-config.json")
        with open(cfg, "w", encoding="utf-8") as fh:
            json.dump(config, fh)
        env = {
            "PATH": self.bin + os.pathsep + os.environ.get("PATH", "/usr/bin:/bin"),
            "HOME": self.tmp,
            "LC_ALL": "C",
            "AWS_REGION": "eu-west-1",
            "CHANGE_SET_NAME": "aca-2388-test",
            "FAKE_AWS_CONFIG": cfg,
            "FAKE_AWS_LOG": self.log,
        }
        proc = subprocess.run(
            ["bash", os.path.join(self.dir, "change-set.sh")], env=env, capture_output=True, text=True, timeout=60
        )
        calls = []
        if os.path.exists(self.log):
            with open(self.log, encoding="utf-8") as fh:
                calls = [json.loads(line) for line in fh if line.strip()]
        return proc, calls

    @staticmethod
    def passed_parameters(calls: list) -> dict:
        """create-change-set's --parameters as {key: "previous" | value}."""
        create = [c for c in calls if "create-change-set" in c]
        if len(create) != 1:
            raise AssertionError(f"expected one create-change-set call, got {len(create)}")
        args = create[0]
        out = {}
        for item in args[args.index("--parameters") + 1 :]:
            if item.startswith("--"):
                break
            fields = dict(f.split("=", 1) for f in item.split(","))
            if fields["ParameterKey"] in out:
                raise AssertionError(f"{fields['ParameterKey']} passed twice")
            out[fields["ParameterKey"]] = "previous" if fields.get("UsePreviousValue") == "true" else fields["ParameterValue"]
        return out

    # -- static checks -------------------------------------------------------------------------------------------------
    def test_is_executable_and_parses(self) -> None:
        self.assertTrue(os.access(SCRIPT, os.X_OK), "change-set.sh must be executable")
        subprocess.run(["bash", "-n", SCRIPT], check=True)

    def test_never_executes_the_change_set(self) -> None:
        for line in self.text.splitlines():
            if "execute-change-set" in line:
                self.assertRegex(line.strip(), r"^(echo|#)", f"execute-change-set run, not printed: {line}")

    def test_no_parameter_list_is_hard_coded(self) -> None:
        # Kept parameters come from the template and the stack, never from a fixed UsePreviousValue list.
        self.assertNotRegex(self.text, r"ParameterKey=[A-Za-z0-9]+,UsePreviousValue")
        self.assertIn("Stacks[0].Parameters[].ParameterKey", self.text)

    def test_ami_extraction_matches_the_template(self) -> None:
        prog = re.search(r"pinned_ami=\"\$\(awk '([^']+)'", self.text)
        self.assertIsNotNone(prog)
        out = subprocess.run(["awk", prog.group(1), TEMPLATE], check=True, capture_output=True, text=True)
        self.assertEqual(out.stdout.strip(), RUNNING_AMI)

    # -- (a) the stack has every parameter -----------------------------------------------------------------------------
    def test_full_stack_keeps_every_other_parameter(self) -> None:
        proc, calls = self.run_script(self.stack())
        self.assertEqual(proc.returncode, 0, proc.stderr)
        self.assertEqual(
            self.passed_parameters(calls),
            {
                "UbuntuAmi": RUNNING_AMI,
                "DataGb": "2048",
                "RootGb": "1024",
                "RootGbAtLaunch": str(LAUNCH_ROOT_GB),
                "InstanceType": "previous",
                "VpcCidr": "previous",
                "SnapshotHourUtc": "previous",
                "AllowTestbed": "previous",
                "DataSnapshotId": "previous",
            },
        )
        self.assertNotIn("new parameter", proc.stdout)
        self.assertIn("change-set: OK: no resource is replaced or removed. Not executed.", proc.stdout)
        # The parameter keys are read from the stack once.
        key_reads = [c for c in calls if "Stacks[0].Parameters[].ParameterKey" in c]
        self.assertEqual(len(key_reads), 1)
        self.assertFalse([c for c in calls if "execute-change-set" in c])

    def test_every_template_parameter_is_passed_or_defaulted(self) -> None:
        proc, calls = self.run_script(self.stack())
        self.assertEqual(proc.returncode, 0, proc.stderr)
        self.assertCountEqual(self.passed_parameters(calls), _template_parameters(TEMPLATE))

    # -- (b) the owner's stack: no AllowTestbed, no RootGbAtLaunch -----------------------------------------------------
    def test_stack_without_allow_testbed_takes_the_template_default(self) -> None:
        proc, calls = self.run_script(self.stack(AllowTestbed=None, RootGbAtLaunch=None, RootGb=str(LAUNCH_ROOT_GB)))
        self.assertEqual(proc.returncode, 0, proc.stderr)
        passed = self.passed_parameters(calls)
        self.assertNotIn("AllowTestbed", passed)
        self.assertEqual(passed["RootGbAtLaunch"], str(LAUNCH_ROOT_GB))
        self.assertEqual(passed["RootGb"], "1024")
        for key in ("InstanceType", "VpcCidr", "SnapshotHourUtc", "DataSnapshotId"):
            self.assertEqual(passed[key], "previous", key)
        lines = proc.stdout.splitlines()
        self.assertIn("change-set: new parameter AllowTestbed: template default false", lines)
        self.assertIn(
            "change-set:   AllowTestbed=false: no change: the testbed stays off (no TestbedClient policy, ec2:* stays denied)",
            lines,
        )
        self.assertIn(
            f"change-set: new parameter RootGbAtLaunch: set to {LAUNCH_ROOT_GB}, the deployed RootGb (the launch size)",
            lines,
        )
        self.assertNotIn("CHANGES BEHAVIOUR", proc.stdout)
        self.assertEqual(len([line for line in lines if "new parameter" in line]), 2)

    def test_every_missing_parameter_is_reported_from_the_template(self) -> None:
        proc, calls = self.run_script(self.stack(AllowTestbed=None, DataSnapshotId=None))
        self.assertEqual(proc.returncode, 0, proc.stderr)
        passed = self.passed_parameters(calls)
        self.assertNotIn("AllowTestbed", passed)
        self.assertNotIn("DataSnapshotId", passed)
        self.assertIn('change-set: new parameter DataSnapshotId: template default ""', proc.stdout.splitlines())

    def test_fake_refuses_what_cloudformation_refused(self) -> None:
        # The fake models the owner's failure: UsePreviousValue for a key the deployed stack lacks.
        proc, _ = self.run_script(self.stack(AllowTestbed=None))
        self.assertEqual(proc.returncode, 0, proc.stderr)
        call = subprocess.run(
            [
                os.path.join(self.bin, "aws"),
                "cloudformation",
                "create-change-set",
                "--parameters",
                "ParameterKey=AllowTestbed,UsePreviousValue=true",
            ],
            env={**os.environ, "FAKE_AWS_CONFIG": os.path.join(self.tmp, "aws-config.json"), "FAKE_AWS_LOG": self.log},
            capture_output=True,
            text=True,
            timeout=60,
        )
        self.assertNotEqual(call.returncode, 0)
        self.assertIn("Cannot specify usePreviousValue as true for a parameter key not in the previous template", call.stderr)

    def test_stack_parameter_dropped_from_the_template_is_not_passed(self) -> None:
        proc, calls = self.run_script(self.stack(OldKnob="x"))
        self.assertEqual(proc.returncode, 0, proc.stderr)
        self.assertNotIn("OldKnob", self.passed_parameters(calls))
        self.assertIn("change-set: stack parameter OldKnob is not in the template: dropped", proc.stdout)

    # -- (c) a new parameter without a Default -------------------------------------------------------------------------
    def test_new_parameter_without_default_stops(self) -> None:
        with open(self.template, encoding="utf-8") as fh:
            body = fh.read()
        body = body.replace("\nParameters:\n", "\nParameters:\n  NewKnob:\n    Type: String\n", 1)
        with open(self.template, "w", encoding="utf-8") as fh:
            fh.write(body)
        proc, calls = self.run_script(self.stack())
        self.assertEqual(proc.returncode, 2, proc.stdout + proc.stderr)
        self.assertIn("new parameter(s) NewKnob not on stack AcademorixBuildBox and without a Default", proc.stderr)
        self.assertFalse([c for c in calls if "create-change-set" in c])

    def test_new_parameter_without_default_already_on_the_stack_is_kept(self) -> None:
        with open(self.template, encoding="utf-8") as fh:
            body = fh.read()
        body = body.replace("\nParameters:\n", "\nParameters:\n  NewKnob:\n    Type: String\n", 1)
        with open(self.template, "w", encoding="utf-8") as fh:
            fh.write(body)
        proc, calls = self.run_script(self.stack(NewKnob="x"))
        self.assertEqual(proc.returncode, 0, proc.stderr)
        self.assertEqual(self.passed_parameters(calls)["NewKnob"], "previous")

    # -- (d) replacement, removal, AMI drift, no changes ---------------------------------------------------------------
    def test_replacement_fails(self) -> None:
        for replacement in ("True", "Conditional"):
            with self.subTest(replacement=replacement):
                changes = [*SAFE_CHANGES, {"Action": "Modify", "LogicalResourceId": "Instance", "Replacement": replacement}]
                proc, _ = self.run_script(self.stack(), changes=changes)
                self.assertEqual(proc.returncode, 1, proc.stdout + proc.stderr)
                self.assertIn("change-set: NOT SAFE: replacement or removal listed:", proc.stderr)
                self.assertIn(f"Instance\t{replacement}", proc.stderr)
                self.assertNotIn("change-set: OK", proc.stdout)

    def test_removal_fails(self) -> None:
        changes = [*SAFE_CHANGES, {"Action": "Remove", "LogicalResourceId": "DailySnapshots"}]
        proc, _ = self.run_script(self.stack(), changes=changes)
        self.assertEqual(proc.returncode, 1, proc.stdout + proc.stderr)
        self.assertIn("removed: DailySnapshots", proc.stderr)

    def test_ami_drift_stops_before_the_change_set(self) -> None:
        proc, calls = self.run_script(self.stack(), ami="ami-0123456789abcdef0")
        self.assertEqual(proc.returncode, 2, proc.stdout + proc.stderr)
        self.assertIn(f"runs ami-0123456789abcdef0 but the template pins {RUNNING_AMI}", proc.stderr)
        self.assertFalse([c for c in calls if "create-change-set" in c])

    def test_no_changes_exits_3_and_deletes_the_change_set(self) -> None:
        proc, calls = self.run_script(self.stack(), changes=[], reason="The submitted information didn't contain changes.")
        self.assertEqual(proc.returncode, 3, proc.stdout + proc.stderr)
        self.assertTrue([c for c in calls if "delete-change-set" in c])

    def test_static_guards_on_replacement_and_removal(self) -> None:
        self.assertIn("Replacement!='False'", self.text)
        self.assertIn("Action=='Remove'", self.text)
        self.assertIn('"ParameterKey=UbuntuAmi,ParameterValue=$pinned_ami"', self.text)
        self.assertIn('"ParameterKey=RootGbAtLaunch,ParameterValue=$launch_root"', self.text)
        self.assertNotIn("UbuntuAmi,UsePreviousValue", self.text)


if __name__ == "__main__":
    unittest.main()
