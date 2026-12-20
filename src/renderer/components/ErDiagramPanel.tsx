import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Button,
  Empty,
  Input,
  Segmented,
  Space,
  Spin,
  Tag,
  Typography,
  message,
} from 'antd';
import {
  AimOutlined,
  ApartmentOutlined,
  DownloadOutlined,
  ReloadOutlined,
  SearchOutlined,
  ZoomInOutlined,
  ZoomOutOutlined,
} from '@ant-design/icons';
import type { SqlDialect } from '@shared/types';
import { toSqlDialect } from '@shared/sqlBuilder';
import {
  buildErGraph,
  exportErDiagramSvg,
  type ErEdge,
  type ErNode,
} from '@shared/erDiagram';
import { getApi, unwrap } from '@renderer/api/client';
import { useAppStore } from '@renderer/store/useAppStore';

export const ErDiagramPanel: React.FC = () => {
  const {
    connections,
    activeConnectionId,
    activeDatabase,
    settings,
    openAlterTableDesigner,
  } = useAppStore();

  const activeConn = connections.find((c) => c.id === activeConnectionId);
  const dialect: SqlDialect = toSqlDialect(activeConn?.type);

  const [loading, setLoading] = useState(false);
  const [nodes, setNodes] = useState<ErNode[]>([]);
  const [edges, setEdges] = useState<ErEdge[]>([]);
  const [relationMode, setRelationMode] = useState<'all' | 'fk' | 'none'>('all');
  const [search, setSearch] = useState('');
  const [hoveredTable, setHoveredTable] = useState<string | null>(null);

  // Pan & Zoom state
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 20, y: 20 });
  const dragRef = useRef<
    | { mode: 'pan'; startX: number; startY: number; origX: number; origY: number }
    | { mode: 'node'; nodeId: string; startX: number; startY: number; origX: number; origY: number }
    | null
  >(null);

  const loadGraph = useCallback(async () => {
    if (!activeConnectionId || !activeDatabase) {
      setNodes([]);
      setEdges([]);
      return;
    }
    setLoading(true);
    try {
      const schemas = await unwrap(
        getApi().mysql.getDatabaseSchemas(activeConnectionId, activeDatabase)
      );
      const graph = buildErGraph(schemas, dialect);
      setNodes(graph.nodes);
      setEdges(graph.edges);
      setZoom(1);
      setPan({ x: 20, y: 20 });
    } catch (err) {
      message.error(err instanceof Error ? err.message : '加载 ER 关系图失败');
    } finally {
      setLoading(false);
    }
  }, [activeConnectionId, activeDatabase, dialect]);

  useEffect(() => {
    void loadGraph();
  }, [loadGraph]);

  const nodeMap = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes]);

  const fkEdgeCount = useMemo(
    () => edges.filter((e) => e.source === 'fk').length,
    [edges]
  );
  const inferredEdgeCount = edges.length - fkEdgeCount;

  const visibleEdges = useMemo(() => {
    if (relationMode === 'none') return [];
    if (relationMode === 'fk') return edges.filter((e) => e.source === 'fk');
    return edges;
  }, [edges, relationMode]);

  const handleMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    if (drag.mode === 'pan') {
      setPan({
        x: drag.origX + (e.clientX - drag.startX),
        y: drag.origY + (e.clientY - drag.startY),
      });
    } else if (drag.mode === 'node') {
      const dx = (e.clientX - drag.startX) / zoom;
      const dy = (e.clientY - drag.startY) / zoom;
      setNodes((prev) =>
        prev.map((n) =>
          n.id === drag.nodeId ? { ...n, x: Math.round(drag.origX + dx), y: Math.round(drag.origY + dy) } : n
        )
      );
    }
  };

  const handleMouseUp = () => {
    dragRef.current = null;
  };

  const handleWheel = (e: React.WheelEvent<SVGSVGElement>) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.1 : 0.9;
    setZoom((z) => Math.max(0.35, Math.min(2, Number((z * factor).toFixed(2)))));
  };

  const handleExportSvg = async () => {
    if (nodes.length === 0) return;
    const isDark =
      document.documentElement.dataset.theme === 'dark' || settings.themeMode === 'dark';
    const svg = exportErDiagramSvg(nodes, visibleEdges, isDark);
    try {
      const res = await unwrap(
        getApi().system.saveTextFile({
          title: '导出 ER 关系图 (SVG)',
          defaultName: `${activeDatabase || 'schema'}-er-diagram.svg`,
          content: svg,
          filterName: 'SVG 矢量图',
          extensions: ['svg'],
        })
      );
      if (!res.canceled) {
        message.success(`已导出高清 SVG 架构图到 ${res.filePath}`);
      }
    } catch (err) {
      message.error(err instanceof Error ? err.message : '导出 SVG 失败');
    }
  };

  if (!activeConnectionId || !activeDatabase) {
    return (
      <div className="card-panel">
        <Empty description="请先在左侧选择连接和数据库，即可自动生成可视化 ER 关系图" />
      </div>
    );
  }

  const q = search.trim().toLowerCase();

  return (
    <Space direction="vertical" style={{ width: '100%' }} size={12}>
      {/* Toolbar */}
      <div className="card-panel">
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: 8,
          }}
        >
          <Space wrap>
            <Tag color="blue" icon={<ApartmentOutlined />} style={{ fontSize: 13 }}>
              可视化 ER 关系图
            </Tag>
            <Typography.Text strong>{activeDatabase}</Typography.Text>
            <Tag>{nodes.length} 张表</Tag>
            <Tag color="green">{fkEdgeCount} 条真实外键</Tag>
            <Tag color="cyan">{inferredEdgeCount} 条推断关联</Tag>
            <Input
              size="small"
              allowClear
              style={{ width: 170 }}
              prefix={<SearchOutlined style={{ color: 'var(--text-muted)' }} />}
              placeholder="高亮搜索表名..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </Space>

          <Space wrap>
            <Segmented
              size="small"
              value={relationMode}
              onChange={(v) => setRelationMode(v as 'all' | 'fk' | 'none')}
              options={[
                { label: '全部关联', value: 'all' },
                { label: '仅真实外键', value: 'fk' },
                { label: '隐藏连线', value: 'none' },
              ]}
            />
            <Button
              size="small"
              icon={<ZoomOutOutlined />}
              onClick={() => setZoom((z) => Math.max(0.35, Number((z - 0.15).toFixed(2))))}
            />
            <Tag style={{ margin: 0 }}>{Math.round(zoom * 100)}%</Tag>
            <Button
              size="small"
              icon={<ZoomInOutlined />}
              onClick={() => setZoom((z) => Math.min(2, Number((z + 0.15).toFixed(2))))}
            />
            <Button
              size="small"
              icon={<AimOutlined />}
              onClick={() => {
                setZoom(1);
                setPan({ x: 20, y: 20 });
              }}
            >
              重置视图
            </Button>
            <Button size="small" icon={<ReloadOutlined />} loading={loading} onClick={() => void loadGraph()}>
              重新排布
            </Button>
            <Button
              size="small"
              type="primary"
              icon={<DownloadOutlined />}
              disabled={nodes.length === 0}
              onClick={() => void handleExportSvg()}
            >
              导出 SVG
            </Button>
          </Space>
        </div>
      </div>

      {/* Interactive SVG Canvas */}
      <div
        className="card-panel"
        style={{ padding: 0, overflow: 'hidden', position: 'relative', height: 'calc(100vh - 235px)', minHeight: 460 }}
      >
        <Spin spinning={loading} style={{ width: '100%', height: '100%' }}>
          {nodes.length === 0 && !loading ? (
            <Empty style={{ marginTop: 120 }} description="当前数据库暂无数据表" />
          ) : (
            <svg
              width="100%"
              height="100%"
              style={{
                display: 'block',
                cursor: dragRef.current?.mode === 'pan' ? 'grabbing' : 'grab',
                background: 'var(--bg-app)',
                userSelect: 'none',
              }}
              onWheel={handleWheel}
              onMouseDown={(e) => {
                if (e.button !== 0) return;
                dragRef.current = {
                  mode: 'pan',
                  startX: e.clientX,
                  startY: e.clientY,
                  origX: pan.x,
                  origY: pan.y,
                };
              }}
              onMouseMove={handleMouseMove}
              onMouseUp={handleMouseUp}
              onMouseLeave={handleMouseUp}
            >
              <defs>
                <pattern id="er-grid" width="24" height="24" patternUnits="userSpaceOnUse">
                  <circle cx="1" cy="1" r="1" fill="var(--border-subtle)" />
                </pattern>
                <marker
                  id="er-arrow-fk"
                  viewBox="0 0 10 10"
                  refX="8"
                  refY="5"
                  markerWidth="6"
                  markerHeight="6"
                  orient="auto-start-reverse"
                >
                  <path d="M 0 1 L 10 5 L 0 9 z" fill="#10b981" />
                </marker>
                <marker
                  id="er-arrow-inferred"
                  viewBox="0 0 10 10"
                  refX="8"
                  refY="5"
                  markerWidth="6"
                  markerHeight="6"
                  orient="auto-start-reverse"
                >
                  <path d="M 0 1 L 10 5 L 0 9 z" fill="var(--accent)" />
                </marker>
                <marker
                  id="er-arrow-hover"
                  viewBox="0 0 10 10"
                  refX="8"
                  refY="5"
                  markerWidth="6"
                  markerHeight="6"
                  orient="auto-start-reverse"
                >
                  <path d="M 0 1 L 10 5 L 0 9 z" fill="#f59e0b" />
                </marker>
              </defs>

              <rect width="100%" height="100%" fill="url(#er-grid)" />

              <g transform={`translate(${pan.x}, ${pan.y}) scale(${zoom})`}>
                {/* Relationship Bezier Curves */}
                {visibleEdges.map((edge) => {
                    const from = nodeMap.get(edge.fromTable);
                    const to = nodeMap.get(edge.toTable);
                    if (!from || !to) return null;
                    const fromRight = from.x + from.width / 2 <= to.x + to.width / 2;
                    const fromIdx = Math.max(
                      0,
                      from.columns.findIndex((c) => c.name === edge.fromColumn)
                    );
                    const toIdx = Math.max(
                      0,
                      to.columns.findIndex((c) => c.name === edge.toColumn)
                    );
                    const x1 = fromRight ? from.x + from.width : from.x;
                    const y1 = from.y + 44 + fromIdx * 24 + 12;
                    const x2 = fromRight ? to.x : to.x + to.width;
                    const y2 = to.y + 44 + toIdx * 24 + 12;
                    const dx = Math.max(52, Math.abs(x2 - x1) * 0.45);
                    const cx1 = fromRight ? x1 + dx : x1 - dx;
                    const cx2 = fromRight ? x2 - dx : x2 + dx;
                    const isHighlighted =
                      hoveredTable === edge.fromTable || hoveredTable === edge.toTable;
                    const isRealFk = edge.source === 'fk';

                    return (
                      <g key={edge.id}>
                        <path
                          d={`M ${x1} ${y1} C ${cx1} ${y1}, ${cx2} ${y2}, ${x2} ${y2}`}
                          fill="none"
                          stroke={isHighlighted ? '#f59e0b' : isRealFk ? '#10b981' : 'var(--accent)'}
                          strokeWidth={isHighlighted ? 2.6 : isRealFk ? 2.1 : 1.6}
                          strokeDasharray={isRealFk ? undefined : '5 3'}
                          opacity={hoveredTable && !isHighlighted ? 0.22 : isRealFk ? 0.95 : 0.8}
                          markerEnd={
                            isHighlighted
                              ? 'url(#er-arrow-hover)'
                              : isRealFk
                                ? 'url(#er-arrow-fk)'
                                : 'url(#er-arrow-inferred)'
                          }
                        />
                        <title>
                          {`${isRealFk ? `[真实外键 ${edge.constraintName ?? ''}] ` : '[*_id 命名推断] '}${edge.fromTable}.${edge.fromColumn} → ${edge.toTable}.${edge.toColumn}`}
                        </title>
                      </g>
                    );
                  })}

                {/* Draggable Table Cards */}
                {nodes.map((node) => {
                  const matched = !q || node.tableName.toLowerCase().includes(q) || node.comment.toLowerCase().includes(q);
                  const isHovered = hoveredTable === node.id;
                  return (
                    <g
                      key={node.id}
                      transform={`translate(${node.x}, ${node.y})`}
                      style={{ cursor: 'move' }}
                      opacity={matched ? 1 : 0.25}
                      onMouseEnter={() => setHoveredTable(node.id)}
                      onMouseLeave={() => setHoveredTable(null)}
                      onDoubleClick={(e) => {
                        e.stopPropagation();
                        void openAlterTableDesigner(node.tableName);
                      }}
                      onMouseDown={(e) => {
                        e.stopPropagation();
                        if (e.button !== 0) return;
                        dragRef.current = {
                          mode: 'node',
                          nodeId: node.id,
                          startX: e.clientX,
                          startY: e.clientY,
                          origX: node.x,
                          origY: node.y,
                        };
                      }}
                    >
                      <rect
                        width={node.width}
                        height={node.height}
                        rx={10}
                        fill="var(--bg-panel)"
                        stroke={isHovered || (q && matched) ? 'var(--accent)' : 'var(--border-subtle)'}
                        strokeWidth={isHovered || (q && matched) ? 2 : 1.2}
                      />
                      <path
                        d={`M 10 0 H ${node.width - 10} Q ${node.width} 0 ${node.width} 10 V 38 H 0 V 10 Q 0 0 10 0 Z`}
                        fill={isHovered ? '#1d4ed8' : '#2563eb'}
                      />
                      <text
                        x={12}
                        y={24}
                        fontSize={13}
                        fontWeight={700}
                        fill="#ffffff"
                        fontFamily="Consolas, sans-serif"
                      >
                        {node.tableName.length > 26
                          ? `${node.tableName.slice(0, 25)}…`
                          : node.tableName}
                      </text>
                      {node.columns.map((col, idx) => {
                        const y = 44 + idx * 24 + 16;
                        const prefix = col.primaryKey ? 'PK ' : col.isFk ? 'FK ' : '';
                        return (
                          <g key={col.name}>
                            <text
                              x={12}
                              y={y}
                              fontSize={12}
                              fill={col.primaryKey ? '#d97706' : col.isFk ? 'var(--accent)' : 'var(--text-primary)'}
                              fontWeight={col.primaryKey ? 700 : 400}
                              fontFamily="Consolas, monospace"
                            >
                              {`${prefix}${col.name}`.slice(0, 20)}
                            </text>
                            <text
                              x={node.width - 12}
                              y={y}
                              textAnchor="end"
                              fontSize={11}
                              fill="var(--text-muted)"
                              fontFamily="Consolas, monospace"
                            >
                              {col.typeLabel.slice(0, 14)}
                            </text>
                          </g>
                        );
                      })}
                    </g>
                  );
                })}
              </g>
            </svg>
          )}
        </Spin>

        <div
          style={{
            position: 'absolute',
            bottom: 10,
            left: 14,
            right: 14,
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: 10,
            fontSize: 11,
            color: 'var(--text-muted)',
            pointerEvents: 'none',
          }}
        >
          <span>
            提示：拖拽空白处平移画布 · 滚轮缩放 · 拖拽任意表卡片调整布局 · 双击表卡片直达表设计器
          </span>
          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 12,
              background: 'var(--bg-panel)',
              border: '1px solid var(--border-subtle)',
              borderRadius: 6,
              padding: '3px 10px',
            }}
          >
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              <span style={{ width: 18, height: 2, background: '#10b981', display: 'inline-block' }} />
              实线 = 真实外键 (FK)
            </span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              <span
                style={{
                  width: 18,
                  height: 0,
                  borderTop: '2px dashed var(--accent)',
                  display: 'inline-block',
                }}
              />
              虚线 = *_id 推断关联
            </span>
          </span>
        </div>
      </div>
    </Space>
  );
};
