# 开发与集成

本次工作流输入快照固定在 `e9f343eca09c240a673e1acaacafebe7691f1ef7`。此 SHA 标识工作流元数据。应用的功能基线取自集成人员逐提交审核通过的 dev，交付时另行记录其完整 SHA。

## 隔离快照

原库只由一名集成人员操作。原库 HEAD 保持在固定的 bootstrap/master，所有工作树均应让 dev 保持未检出。私有适配器、财务资料、凭据和真实配置绝不能进入模型可见工作树或任何 Git 历史。忽略规则不能清理既有历史。分发前检查 dev 全部可达提交的树、差异及提交信息。若来源含私有历史，应从审核清单重建干净库。

集成人员在可信环境从已审核的干净库导出单分支快照。每个工作者各用一份，只交付 bundle 和记录的 SHA。

```sh
BASE=$(git rev-parse --verify 'refs/heads/dev^{commit}')
printf '%s\n' "$BASE" > snapshot.sha
git bundle create snapshot.bundle refs/heads/dev
test "$(git bundle list-heads snapshot.bundle refs/heads/dev | cut -d' ' -f1)" = "$BASE"
```

每个工作者可使用独立虚拟机，或经批准的本地独立、干净且仅含审核源码的克隆工作区，各自拥有工作树、索引及对象库。仅提供经审核的快照、工具和测试输入，禁止访问原库、共享 Git 目录、其他工作者及私有资料或挂载。允许沿用宿主现有的 Codex 授权，无需另行登录；不得查看、复制或转发凭据。以下命令在该独立环境内运行。

```sh
BASE=$(cat snapshot.sha)
git clone -b dev snapshot.bundle worker
cd worker
test "$(git rev-parse HEAD)" = "$BASE" || exit 1
git switch -c feature
codex
```

工作者保留每个提交，记录不可变候选 SHA，用 `git bundle create ../candidate.bundle feature ^"$BASE"` 交付。集成人员在独立审核库中导入候选并逐个检查 `git rev-list --reverse "$BASE..$CANDIDATE"` 的提交、父提交、完整差异及新增文件，包括合并提交对每个父提交的差异。逐提交审核材料来源、权限及测试，允许审核后的测试改动。每项新增文件例外须明确批准。在隔离审核克隆中检查每个中间树、忽略路径、符号链接和子模块。原库不得从工作者对象库或暂存区直接导入；审核通过后从隔离库重新打包，仅传输已审核提交的可达对象。只把审核通过的对象导入原库。导入私有内容之后再删除引用仍会留下对象。

## 推进 dev

仅集成人员在原库调用工具。先独立记录并审核当前 dev、工作者出发时记录的 BASE 和候选 SHA。参数顺序为预期 dev、功能基线、候选、测试命令及其参数。从固定的集成人员副本调用工具和独立测试；应用变更另需完整适用测试套件。测试缓存及临时输出应放在树外或在退出前清理。

```sh
PYTHONDONTWRITEBYTECODE=1 "$TRUSTED/tools/integrate-dev" "$EXPECTED_DEV" "$BASE" "$CANDIDATE" python3 "$TRUSTED/tests/test_dev_workflow.py"
```

工具锁定位于 Git 公共目录，所有接触 dev 的引用更新及检出操作必须遵守同一把 integrate-dev.lock 锁。工具在新建的分离工作树逐提交测试，再用 --no-ff 合并并测试合并结果，确认树与索引干净，最后按旧 SHA 原子更新 dev。过期、冲突及测试失败均保留原 dev。并发候选过期后须审核新的 dev 并重新运行；发生回退时重新确认原基线仍属当前历史。禁止自动变基。原库索引和调用者的工作树归其所有者管理。

每个候选提交和最终合并树都必须通过集成人员固定版本的 tools/verify-dist。它从 Git 对象导出前端输入，在空目录执行 npm ci 和 npm run build，并逐文件比较 dist。依赖优先从离线缓存安装；缓存缺失时允许按审核后的锁文件获取依赖。审核 package.json、锁文件、构建脚本与来源后再执行。父级交付前须在真实应用的干净克隆根目录运行 "$TRUSTED/tools/verify-dist"。只在发布方本地克隆推进 dev，生产发布脚本由发布方在库外维护。

## 交付清单

.gitignore 与 .dockerignore 由本次明确审核的两份逐行路径清单生成。清单、compose.yaml 及 private-mount.paths 只供集成人员离线审核，不随交付提交。父级应从独立干净克隆提供审核过的 ledger、manage.py、目录数据和预构建 dist；每次重新生成前核对完整文件集与每个产物的字节，排除残留包。Git 忽略规则仅对未跟踪文件生效，还须核对已跟踪文件列表。

只有在逐项批准新增或删除路径后才重新生成。在可信快照根目录运行以下命令。清单只允许普通文件的规范相对路径；另行核对来源无符号链接及私有内容。目录例外仅供 Git 遍历，Docker 使用不带前导斜杠的精确文件例外。

```python
from pathlib import Path

def inventory(name):
    return set(Path(name).read_text().splitlines())

inputs = inventory("reviewed-input.paths") | inventory("reviewed-dist.paths")
workflow = set("Dockerfile docker-compose.yml.example AGENTS.md .gitignore .dockerignore tools/integrate-dev tools/verify-dist tests/test_dev_workflow.py".split())
files = inputs | workflow
assert not files.intersection(inventory("private-mount.paths"))
for f in files:
    p = Path(f)
    assert f and f == f.strip() and f == str(p) and not p.is_absolute()
    assert f != "." and ".." not in p.parts and ".git" not in p.parts
    assert not any(c in f for c in "*?[]\\")
dirs = {str(d) for f in files for d in Path(f).parents if str(d) != "."}
Path(".gitignore").write_text("*\n" + "".join("!/"+d+"/\n" for d in sorted(dirs))
                              + "".join("!/"+f+"\n" for f in sorted(files)))
Path(".dockerignore").write_text("**\n" + "".join("!"+f+"\n" for f in sorted(inputs-workflow)))
```

## 镜像与运行条件

默认 release 使用发布方预置的本机 ibookkeeping-runtime:pg16-py312-v1，构建参数 VCS_REF 必须是已审核应用提交的完整 40 位小写十六进制 SHA。镜像标签为 ibookkeeping-common:${VCS_REF}。generic 目标保留通用前端和 Python 依赖构建路径。发布方应核对运行时基础镜像来源、依赖及 /app 初始内容。

Compose 示例要求发布方提供 PostgreSQL 服务、固定库名 ibook、固定用户名 ibook、密码和已准备的 schema，通过 IBOOK_PG_SOCKET 指定检出目录外的预置 Unix 套接字目录的绝对路径。容器通过 IBOOK_DB_HOST=/var/run/postgresql 连接。UID/GID 1000:1000 需要连接套接字并读取模块的权限。IBOOK_PRIVATE_MODULES 指向检出目录外的绝对路径，其中每个清单文件按原目录结构单独只读挂载。私有实现由发布方原样提供。IBOOK_SECRET、IBOOK_DB_PASSWORD 及 IBOOK_HOSTS 由发布方配置，沿用现有认证、HTTPS 和路径前缀边界。两个 Web 实例分别在所有 IPv4 接口发布 8017、8018，共用一个 scheduler。LAN 使用 HTTP；前缀实例启用 HTTPS 和 /ibookkeeping 安全 cookie 路径，两端使用独立 cookie。示例没有网络 ACL。仅在操作者运行需要归档源资料的迁移命令时，才将库外资料分别只读挂载到原始路径。启动过程不执行迁移，数据库不发布端口。
