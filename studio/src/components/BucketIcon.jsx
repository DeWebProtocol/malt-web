import React from 'react'
import clsx from 'clsx'

import './BucketIcon.css'
export default function BucketIcon({ encrypted, archived }) {
  const id = React.useId()
  return (
    <>
      <svg
        data-bucketicon=""
        viewBox="0 0 80 72"
        aria-hidden="true"
        className={clsx('bucket-icon', { encrypted, archived })}
      >
        <defs data-bucketicon="">
          <linearGradient data-bucketicon="" id={id} x2="0.16" y2="1">
            <stop data-bucketicon="" stopColor="var(--folder-lit)" />
            <stop data-bucketicon="" offset="1" stopColor="var(--folder-edge)" />
          </linearGradient>
        </defs>
        <path
          data-bucketicon=""
          d="M5 56V14q0-5 5-5h18q3 0 5 2l6 6h27q6 0 6 6v32q0 6-6 6H11q-6 0-6-5Z"
          fill="var(--folder-back)"
        />
        <path data-bucketicon="" d="m12 24 51-8a3 3 0 0 1 4 3l2 26-57 6Z" fill="#e9edec" stroke="#0001" />
        <path data-bucketicon="" d="m13 27 52-6q4-.5 4 3v24H13Z" fill="white" stroke="#0001" />
        <path
          data-bucketicon=""
          d="M5 56V31q0-4 5-4h62q5 0 4 5l-5 25q-.8 5-6 5H11q-6 0-6-6Z"
          fill={'url(#' + id + ')'}
          stroke="#11121518"
        />
        {encrypted ? (
          <path
            data-bucketicon=""
            d="M34 43h12v10H34zM36 43v-3a4 4 0 0 1 8 0v3"
            fill="none"
            stroke="var(--folder-ink)"
            strokeWidth="2.4"
            strokeLinejoin="round"
          />
        ) : (
          <path
            data-bucketicon=""
            d="M30 41h4v12h-4zm4-4h4v4h-4zm4 4h4v8h-4zm4-4h4v4h-4zm4 4h4v12h-4z"
            transform="matrix(1 0 -.09 1 4 0)"
            fill="var(--folder-ink)"
          />
        )}
      </svg>
    </>
  )
}
