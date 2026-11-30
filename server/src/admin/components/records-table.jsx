import React from 'react'
import { useLocation, useNavigate } from 'react-router'
import { Loader, Table, TableBody } from '@adminjs/design-system'
import {
  NoRecords,
  RecordInList,
  RecordsTableHeader,
  SelectedRecords,
  ViewHelpers,
} from 'adminjs'

const getResourceElementCss = (resourceId, suffix) => `${resourceId}-${suffix}`

/**
 * AdminJS marks the header checkbox checked when ANY row is selected.
 * Override so: none = unchecked, some = indeterminate, all = checked.
 */
export default function RecordsTable(props) {
  const {
    resource,
    records,
    actionPerformed,
    sortBy,
    direction,
    isLoading,
    onSelect,
    selectedRecords,
    onSelectAll,
  } = props

  const { pathname, search, hash } = useLocation()
  const navigate = useNavigate()

  const openOrder = (event) => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return

    const urls = new ViewHelpers()
    const listPath = urls.resourceUrl({ resourceId: resource.id })
    if (pathname !== listPath && pathname !== `${listPath}/`) return

    const target = event.target
    if (!(target instanceof Element)) return
    const row = target.closest('tr[data-id]')
    const record = records.find(({ id }) => String(id) === row?.dataset.id)
    if (!record) return

    const link = target.closest('a')
    if (link && (link.hasAttribute('download') || (link.target && link.target !== '_self'))) return
    if (!link && target.closest('button, input, label, select, textarea, svg, .tokri-rzp-cell')) return

    const orderActions = record.recordActions.filter(({ name }) => name === 'show' || name === 'edit')
    const actionUrl = ({ name }) => urls.recordActionUrl({ resourceId: resource.id, recordId: record.id, actionName: name })
    const action = link
      ? orderActions.find((item) => actionUrl(item) === link.getAttribute('href'))
      : orderActions.find(({ name }) => name === 'show') || orderActions.find(({ name }) => name === 'edit')
    if (!action || action.showInDrawer || action.component === false) return

    event.preventDefault()
    event.stopPropagation()
    navigate(actionUrl(action), {
      state: { ordersListUrl: `${pathname}${search}${hash}` },
    })
  }

  if (!records.length) {
    if (isLoading) return <Loader />
    return <NoRecords resource={resource} />
  }

  const selectedCount = selectedRecords
    ? records.filter((record) => selectedRecords.some((selected) => selected.id === record.id)).length
    : 0
  const selectedAll = selectedCount > 0 && selectedCount === records.length
  const indeterminate = selectedCount > 0 && selectedCount < records.length
  const recordsHaveBulkAction = !!records.find((record) => record.bulkActions.length)

  const contentTag = getResourceElementCss(resource.id, 'table')
  const selectedTag = getResourceElementCss(resource.id, 'table-selected-records')
  const bodyTag = getResourceElementCss(resource.id, 'table-body')

  return (
    <Table data-css={contentTag}>
      <SelectedRecords
        resource={resource}
        selectedRecords={selectedRecords}
        data-css={selectedTag}
      />
      <RecordsTableHeader
        properties={resource.listProperties}
        titleProperty={resource.titleProperty}
        direction={direction}
        sortBy={sortBy}
        onSelectAll={recordsHaveBulkAction ? onSelectAll : undefined}
        selectedAll={selectedAll}
        indeterminate={indeterminate}
      />
      <TableBody data-css={bodyTag} onClickCapture={resource.id === 'Order' ? openOrder : undefined}>
        {records.map((record) => (
          <RecordInList
            record={record}
            resource={resource}
            key={record.id}
            actionPerformed={actionPerformed}
            isLoading={isLoading}
            onSelect={onSelect}
            isSelected={
              selectedRecords && !!selectedRecords.find((selected) => selected.id === record.id)
            }
          />
        ))}
      </TableBody>
    </Table>
  )
}
