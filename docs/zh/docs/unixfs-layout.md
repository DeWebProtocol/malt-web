# MALT UnixFS 应用模型 {#malt-unixfs-application-model}

UnixFS 把不可变的内容组织成文件和目录，再用类型化认证来验证它们之间的关系。运行时和 Studio 负责解释文件和目录，Core 负责派生标签、处理坐标和树证明，并按根描述符选择布局。哪些标签要保留、如何找到文件内容，都由应用决定。

`malt add --target malt` 生成 MALT 认证结构。`--target merkle-dag` 导入兼容 IPFS 的 UnixFS 块并返回 DAG CID，链接重放不提供 MALT 证明。

## 选择布局 {#choosing-a-layout}

| 命令行布局 | 认证关系 |
| --- | --- |
| `--layout flat-v1` | 同一 Prefix 根下用完整路径作为标签，可直接指向内容或目录清单。 |
| `--layout rooted-v1` | 各目录按直接子项命名，沿路径段在 Prefix 根之间遍历。 |

Studio 新建普通存储桶时默认选分层布局，包括托管网关的 **My Bucket**。加密存储桶必须使用扁平布局，独立导入也默认使用扁平布局。客户端从存储桶元数据读取实际选择。

未使用的存储桶可在 **Buckets → Settings** 中选择 **Layout**，再点 **Save settings**。一旦存在上传、暂存数据或分支历史，托管网关就锁定布局。删除文件仍保留历史。

扁平布局只需一个 `docs/guide.txt` 标签。分层布局先找 `docs`，再在目录根下解析 `guide.txt`。

## 清单与内容 {#manifests-and-payloads}

目录清单使用规范的 V2 JSON，显式包含 `name` 和 `type`。当前运行时拒绝仅含名称的 V1 编码和原始清单回退，不会从根布局猜测文件类型。

遍历终点为 Prefix 根时，显式选择普通应用标签 `@payload`，其编码为 `"QHBheWxvYWQ="`。扁平路径直接指向内容或清单时无需追加查询。

分块文件通过位置布局认证数量、元数据 CID 和有序块 CID。根的载荷 CID 绑定规范的 `malt.unixfs.chunks/1` JSON，`chunk_size` 和 `total_size` 使用十进制字符串。读取端先核验元数据及其与认证数量的关系，把字节范围换成元素索引范围，再验证区间证据、下载并核对分块内容和长度，最后截取目标区间。加密 UnixFS 还根据加密清单检查 CID 绑定的密文宽度。

## MALT 目标下的目录符号链接 {#malt-target-symlink-directory-boundary}

`malt add --target malt --layout rooted-v1` 可以跟随指向目录的符号链接，将其物化为经过认证的 Prefix 子根。扁平模式在上传之前拒绝跟随目录符号链接。指向文件的链接按目标内容导入。

`--target merkle-dag` 保留符号链接目标文本，将它写入 IPFS UnixFS 符号链接节点，不跟随本地链接。

## Merkle DAG 的 UnixFS 术语 {#merkle-dag-unixfs-terminology}

兼容导入与基线测试使用 `--target merkle-dag`。请分别说明文件分块树布局和目录物化策略。

文件布局

```text
file-layout=balanced|trickle
```

目录策略

```text
dir-layout=basic|hamt|adaptive
```

HAMT 是目录或映射关系基线。大文件范围读取比较的是 Merkle/UnixFS 分块结构与 MALT 位置分块结构。
